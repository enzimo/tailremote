#include "Transfer.h"
#include "TransferInternal.h"
#include "I18n.h"
#include "WinFs.h"
#include <objbase.h>
#include <shlobj.h>
#include <wtsapi32.h>
#include <algorithm>
#include <cctype>
#include <chrono>
#include <cwctype>

namespace tv {
namespace {

// Returns: 1 = LocalSystem, 0 = normal user, -1 = error.
int queryLocalSystemProcess() {
    static const int cached = []() -> int {
        HANDLE tok = nullptr;
        if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &tok)) return -1;
        DWORD needed = 0;
        GetTokenInformation(tok, TokenUser, nullptr, 0, &needed);
        int state = -1;
        if (needed > 0) {
            std::vector<BYTE> buf(needed);
            if (GetTokenInformation(tok, TokenUser, buf.data(), needed, &needed)) {
                auto* user = reinterpret_cast<TOKEN_USER*>(buf.data());
                state = IsWellKnownSid(user->User.Sid, WinLocalSystemSid) ? 1 : 0;
            }
        }
        CloseHandle(tok);
        return state;
    }();
    return cached;
}

bool isLocalSystemProcess(bool& out, std::string* err = nullptr) {
    int state = queryLocalSystemProcess();
    if (state < 0) {
        if (err) *err = "Could not determine process identity.";
        return false;
    }
    out = (state == 1);
    return true;
}

HANDLE querySessionUserToken() {
    DWORD sessionId = 0;
    if (!ProcessIdToSessionId(GetCurrentProcessId(), &sessionId))
        sessionId = WTSGetActiveConsoleSessionId();
    if (sessionId == 0xFFFFFFFF) return nullptr;
    HANDLE userToken = nullptr;
    if (!WTSQueryUserToken(sessionId, &userToken)) return nullptr;
    return userToken;
}

bool knownFolder(REFKNOWNFOLDERID id, std::wstring& out, std::string* err = nullptr) {
    bool isSys = false;
    if (!isLocalSystemProcess(isSys, err)) return false;
    HANDLE userToken = querySessionUserToken();
    if (isSys && !userToken) {
        if (err) *err = "Could not resolve session user folder";
        return false;
    }

    PWSTR p = nullptr;
    HRESULT hr = SHGetKnownFolderPath(id, 0, userToken, &p);
    if (FAILED(hr) && userToken && !isSys)
        hr = SHGetKnownFolderPath(id, 0, nullptr, &p);
    if (userToken) CloseHandle(userToken);
    if (FAILED(hr) || !p) {
        if (err) *err = "Could not resolve destination folder";
        return false;
    }
    out.assign(p);
    CoTaskMemFree(p);
    return true;
}

} // namespace

namespace transfer_detail {

SessionUserImpersonation::SessionUserImpersonation(bool requireInService) {
    bool isSys = false;
    if (!isLocalSystemProcess(isSys, &error)) {
        ok = false;
        return;
    }
    if (!isSys) return;
    HANDLE tok = querySessionUserToken();
    if (!tok) {
        ok = false;
        if (requireInService) error = "Active user session unavailable for clipboard file access.";
        return;
    }
    impersonating = ImpersonateLoggedOnUser(tok) != FALSE;
    CloseHandle(tok);
    if (!impersonating) {
        ok = false;
        if (requireInService) error = "Failed to impersonate session user.";
    }
}

SessionUserImpersonation::~SessionUserImpersonation() {
    if (impersonating && !RevertToSelf()) {
        __fastfail(FAST_FAIL_FATAL_APP_EXIT);
    }
}

bool clipboardTempDir(std::wstring& out, std::string* err) {
    bool isSys = false;
    if (!isLocalSystemProcess(isSys, err)) return false;
    std::wstring base;
    if (isSys) {
        // Require a resolved user temp directory in service mode.
        if (!knownFolder(FOLDERID_LocalAppData, base, err)) return false;
        out = fs::join(fs::join(base, L"Temp"), L"TailRemoteClipboard");
        return true;
    }
    if (knownFolder(FOLDERID_LocalAppData, base)) {
        out = fs::join(fs::join(base, L"Temp"), L"TailRemoteClipboard");
        return true;
    }
    out = fs::join(fs::tempDirectory(), L"TailRemoteClipboard");
    return true;
}

bool isReparsePoint(const std::wstring& p) {
    DWORD attrs = GetFileAttributesW(p.c_str());
    return attrs == INVALID_FILE_ATTRIBUTES || (attrs & FILE_ATTRIBUTE_REPARSE_POINT) != 0;
}

std::string randomToken() {
    GUID g{};
    CoCreateGuid(&g);
    wchar_t buf[40]{};
    StringFromGUID2(g, buf, 40);
    std::string out;
    for (auto c : std::wstring_view(buf).substr(1, 36)) out.push_back(static_cast<char>(c));
    return out;
}

} // namespace transfer_detail

using namespace transfer_detail;

namespace {

void cleanupStaleClipboardTempFilesInDir(const std::wstring& dir) {
    if (!fs::exists(dir) || isReparsePoint(dir)) return;
    FILETIME nowFt{};
    GetSystemTimeAsFileTime(&nowFt);
    const uint64_t now100ns = (static_cast<uint64_t>(nowFt.dwHighDateTime) << 32) | nowFt.dwLowDateTime;
    constexpr uint64_t kMaxAge100ns = 24ULL * 3600ULL * 10'000'000ULL;
    fs::forEachDirEntry(dir, [&](const fs::DirEntry& entry) {
        if (entry.isReparsePoint() || (!entry.isRegularFile() && !entry.isDirectory())) return;
        const uint64_t mtime100ns = (static_cast<uint64_t>(entry.lastWriteTime.dwHighDateTime) << 32) |
                                    entry.lastWriteTime.dwLowDateTime;
        if (now100ns > mtime100ns && (now100ns - mtime100ns) > kMaxAge100ns) {
            if (entry.isDirectory()) {
                fs::removeAll(entry.path);
            } else {
                fs::removePath(entry.path);
            }
        }
    });
}

void cleanupStaleClipboardTempFiles() {
    std::wstring dir;
    if (!clipboardTempDir(dir)) return;
    SessionUserImpersonation impersonate(/*requireInService=*/false);
    if (!impersonate.ok) return;
    cleanupStaleClipboardTempFilesInDir(dir);
}

std::wstring sanitizeFilename(const std::string& raw) {
    auto decoded = i18n::toWide(transfer_path::percentDecodeLenient(raw));
    // Extract leaf component after any '/' or '\\'
    auto pos = decoded.find_last_of(L"/\\");
    if (pos != std::wstring::npos) decoded = decoded.substr(pos + 1);
    for (auto& ch : decoded) {
        if (ch < 32 || wcschr(L"<>:\"/\\|?*", ch) != nullptr) ch = L'_';
    }
    while (!decoded.empty() && (decoded.front() == L' ' || decoded.front() == L'\t')) decoded.erase(decoded.begin());
    while (!decoded.empty() && (decoded.back() == L' ' || decoded.back() == L'\t' || decoded.back() == L'.')) decoded.pop_back();
    if (decoded.empty() || decoded == L"." || decoded == L"..") {
        auto secs = std::chrono::duration_cast<std::chrono::seconds>(
            std::chrono::system_clock::now().time_since_epoch()).count();
        return L"file-" + std::to_wstring(secs);
    }
    if (transfer_path::isWindowsReservedDeviceName(i18n::toUtf8(decoded))) {
        decoded.insert(decoded.begin(), L'_');
    }
    return decoded;
}

bool ensureSafeSubdirectories(const std::wstring& rootDir, const std::vector<std::string>& dirSegments,
                              std::wstring& outDir, std::string* err) {
    std::wstring cur = rootDir;
    for (const auto& seg : dirSegments) {
        cur = fs::join(cur, i18n::toWide(seg));
        DWORD attrs = GetFileAttributesW(cur.c_str());
        if (attrs == INVALID_FILE_ATTRIBUTES) {
            if (!CreateDirectoryW(cur.c_str(), nullptr)) {
                const DWORD createErr = GetLastError();
                if (createErr != ERROR_ALREADY_EXISTS) {
                    if (err) *err = "Could not create destination subdirectory";
                    return false;
                }
            }
            attrs = GetFileAttributesW(cur.c_str());
        }
        if (attrs == INVALID_FILE_ATTRIBUTES ||
            (attrs & FILE_ATTRIBUTE_REPARSE_POINT) != 0 ||
            (attrs & FILE_ATTRIBUTE_DIRECTORY) == 0) {
            if (err) *err = "Invalid destination directory";
            return false;
        }
    }
    outDir = std::move(cur);
    return true;
}

bool createExclusiveFile(const std::wstring& dir, const std::wstring& filename,
                         Transfer::UploadFile& out, std::string* err) {
    auto tryCreate = [](const std::wstring& candidate) -> HANDLE {
        return CreateFileW(
            candidate.c_str(),
            GENERIC_WRITE | DELETE,
            FILE_SHARE_READ,
            nullptr,
            CREATE_NEW,
            FILE_ATTRIBUTE_NORMAL,
            nullptr);
    };
    auto fail = [&]() {
        if (err) *err = "Could not create destination file";
        return false;
    };
    auto candidate = fs::join(dir, filename);
    HANDLE h = tryCreate(candidate);
    if (h != INVALID_HANDLE_VALUE) { out = {h, std::move(candidate)}; return true; }
    if (GetLastError() != ERROR_FILE_EXISTS) return fail();

    auto stem = fs::stem(candidate);
    auto ext = fs::extension(candidate);
    for (int i = 1; i <= 999; ++i) {
        auto next = fs::join(dir, stem + L" (" + std::to_wstring(i) + L")" + ext);
        h = tryCreate(next);
        if (h != INVALID_HANDLE_VALUE) { out = {h, std::move(next)}; return true; }
        if (GetLastError() != ERROR_FILE_EXISTS) return fail();
    }
    auto fallback = fs::join(dir, i18n::toWide(randomToken()) + L"-" + filename);
    h = tryCreate(fallback);
    if (h == INVALID_HANDLE_VALUE) return fail();
    out = {h, std::move(fallback)};
    return true;
}

bool hasWinParentTraversal(const std::wstring& path) {
    size_t i = 0;
    while (i < path.size()) {
        while (i < path.size() && (path[i] == L'\\' || path[i] == L'/')) ++i;
        size_t start = i;
        while (i < path.size() && path[i] != L'\\' && path[i] != L'/') ++i;
        if (i > start && (i - start) == 2 && path[start] == L'.' && path[start + 1] == L'.') {
            return true;
        }
    }
    return false;
}

std::wstring lowercasePath(std::wstring s) {
    for (auto& ch : s) ch = static_cast<wchar_t>(std::towlower(ch));
    const size_t minLen = std::max<size_t>(3, fs::rootPath(s).size());
    while (s.size() > minLen && (s.back() == L'\\' || s.back() == L'/')) s.pop_back();
    return s;
}

bool isWslUncPath(std::wstring_view raw) {
    if (raw.size() < 8) return false;
    if (!(fs::isSep(raw[0]) && fs::isSep(raw[1]))) return false;
    size_t i = 2;
    size_t hostStart = i;
    while (i < raw.size() && !fs::isSep(raw[i])) ++i;
    if (i >= raw.size()) return false;
    std::wstring host(raw.substr(hostStart, i - hostStart));
    for (auto& c : host) c = static_cast<wchar_t>(std::towlower(c));
    if (host != L"wsl.localhost" && host != L"wsl$") return false;
    ++i;
    size_t shareStart = i;
    while (i < raw.size() && !fs::isSep(raw[i])) ++i;
    return i > shareStart;
}

bool canonicalizeRealDirectory(const std::wstring& raw, std::wstring& outCanonical) {
    if (raw.size() < 3) return false;
    const wchar_t drive = raw[0];
    const bool isDrivePath =
        ((drive >= L'A' && drive <= L'Z') || (drive >= L'a' && drive <= L'z')) &&
        raw[1] == L':' && (raw[2] == L'\\' || raw[2] == L'/');
    if (!isDrivePath && !isWslUncPath(raw)) {
        return false;
    }
    if (hasWinParentTraversal(raw)) return false;

    HANDLE h = CreateFileW(
        raw.c_str(),
        FILE_READ_ATTRIBUTES,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        nullptr,
        OPEN_EXISTING,
        FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT,
        nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;

    BY_HANDLE_FILE_INFORMATION info{};
    const BOOL gotInfo = GetFileInformationByHandle(h, &info);
    if (!gotInfo || (info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) == 0 ||
        (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) != 0) {
        CloseHandle(h);
        return false;
    }

    wchar_t finalBuf[MAX_PATH * 4]{};
    const DWORD len = GetFinalPathNameByHandleW(h, finalBuf, static_cast<DWORD>(std::size(finalBuf)), FILE_NAME_NORMALIZED);
    CloseHandle(h);
    if (len == 0 || len >= std::size(finalBuf)) return false;

    std::wstring canon(finalBuf, len);
    if (canon.rfind(L"\\\\?\\UNC\\", 0) == 0) {
        canon = L"\\\\" + canon.substr(8);
    } else if (canon.rfind(L"\\\\?\\", 0) == 0) {
        canon.erase(0, 4);
    }
    canon = fs::stripTrailingSeparators(canon);
    outCanonical = std::move(canon);
    return true;
}

} // namespace

Transfer::Transfer(const std::wstring& fixtureDirectory)
    : fixtureDirectory_(fixtureDirectory), lastSeq_(GetClipboardSequenceNumber()) {
    if (!fixtureDirectory_.empty()) {
        downloads_.emplace_back("known", DownloadEntry{fs::join(fixtureDirectory_, L"文件 café.png"), "文件 café.png"});
    } else cleanupStaleClipboardTempFiles();
}

bool Transfer::registerProbedFolder(const std::string& utf8Path) const {
    if (utf8Path.empty() || utf8Path.size() > 2048) return false;
    std::wstring canonical;
    {
        SessionUserImpersonation impersonate(/*requireInService=*/false);
        if (!impersonate.ok) return false;
        if (!canonicalizeRealDirectory(i18n::toWide(utf8Path), canonical)) return false;
    }
    const std::wstring key = lowercasePath(canonical);
    const uint64_t nowMs = GetTickCount64();
    constexpr uint64_t kTtlMs = 15ULL * 60ULL * 1000ULL;
    std::lock_guard lock(probedFoldersMutex_);
    probedFolders_.erase(
        std::remove_if(probedFolders_.begin(), probedFolders_.end(),
                       [&](const ProbedFolderEntry& item) {
                           return item.activeCount <= 0 && item.expiresAtMs <= nowMs;
                       }),
        probedFolders_.end());
    for (auto& item : probedFolders_) {
        if (item.key == key) {
            item.expiresAtMs = nowMs + kTtlMs;
            return true;
        }
    }
    if (probedFolders_.size() >= 64) {
        auto it = std::find_if(probedFolders_.begin(), probedFolders_.end(),
                               [](const ProbedFolderEntry& item) { return item.activeCount <= 0; });
        if (it != probedFolders_.end()) probedFolders_.erase(it);
    }
    probedFolders_.push_back(ProbedFolderEntry{key, nowMs + kTtlMs, 0});
    return true;
}

void Transfer::releaseProbedFolderLease(const std::wstring& leaseKey) const {
    if (leaseKey.empty()) return;
    const uint64_t nowMs = GetTickCount64();
    constexpr uint64_t kTtlMs = 15ULL * 60ULL * 1000ULL;
    std::lock_guard lock(probedFoldersMutex_);
    for (auto& entry : probedFolders_) {
        if (entry.key == leaseKey) {
            entry.activeCount = std::max(0, entry.activeCount - 1);
            entry.expiresAtMs = nowMs + kTtlMs;
            break;
        }
    }
}

bool Transfer::validateFolderDestination(const std::string& rawDestinationPath, std::wstring& outCanonical,
                                         std::string* err, int* httpStatus,
                                         bool acquireLease, std::wstring* outLeaseKey) const {
    auto fail = [&](int status, const char* msg) {
        if (httpStatus) *httpStatus = status;
        if (err) *err = msg;
        return false;
    };
    if (rawDestinationPath.empty() || rawDestinationPath.size() > 2048) {
        return fail(400, "Invalid destination folder.");
    }
    const std::string decoded = transfer_path::percentDecodeLenient(rawDestinationPath);
    if (decoded.empty() || decoded.size() > 2048) {
        return fail(400, "Invalid destination folder.");
    }
    for (unsigned char c : decoded) {
        if (c < 0x20 || c == 0x7F) return fail(400, "Invalid destination folder.");
    }
    const std::wstring wide = i18n::toWide(decoded);
    if (!canonicalizeRealDirectory(wide, outCanonical)) {
        return fail(400, "Invalid destination folder.");
    }

    const std::wstring key = lowercasePath(outCanonical);
    const uint64_t nowMs = GetTickCount64();
    constexpr uint64_t kTtlMs = 15ULL * 60ULL * 1000ULL;
    bool isProbed = false;
    {
        std::lock_guard lock(probedFoldersMutex_);
        for (auto& entry : probedFolders_) {
            if (entry.key == key && (entry.activeCount > 0 || entry.expiresAtMs > nowMs)) {
                entry.expiresAtMs = nowMs + kTtlMs;
                if (acquireLease) {
                    ++entry.activeCount;
                    if (outLeaseKey) *outLeaseKey = key;
                }
                isProbed = true;
                break;
            }
        }
    }
    if (!isProbed) {
        return fail(403, "Destination folder is not permitted.");
    }
    return true;
}

bool Transfer::createUploadFile(const std::string& rawFilename, const std::string& destination,
                                UploadFile& out, std::string* err,
                                const std::string& rawRelativePath,
                                const std::string& transferId,
                                int* httpStatus,
                                const std::string& rawDestinationPath) const {
    return createUploadEntry(/*isDirectory=*/false, rawFilename, destination, out, err, rawRelativePath, transferId, httpStatus, rawDestinationPath);
}

bool Transfer::createUploadDirectory(const std::string& rawFilename, const std::string& destination,
                                     UploadFile& out, std::string* err,
                                     const std::string& rawRelativePath,
                                     const std::string& transferId,
                                     int* httpStatus,
                                     const std::string& rawDestinationPath) const {
    return createUploadEntry(/*isDirectory=*/true, rawFilename, destination, out, err, rawRelativePath, transferId, httpStatus, rawDestinationPath);
}

bool Transfer::createUploadEntry(bool isDirectory, const std::string& rawFilename, const std::string& destination,
                                 UploadFile& out, std::string* err,
                                 const std::string& rawRelativePath,
                                 const std::string& transferId,
                                 int* httpStatus,
                                 const std::string& rawDestinationPath) const {
    auto fail = [&](int status, const char* msg) {
        if (httpStatus) *httpStatus = status;
        if (err) *err = msg;
        return false;
    };
    if (!transferId.empty() && !transfer_path::isValidTransferId(transferId)) {
        return fail(400, "Invalid transfer ID.");
    }

    std::vector<std::string> dirSegments;
    std::wstring leafWide;
    if (!rawRelativePath.empty()) {
        auto parsed = transfer_path::parseSafeRelativePath(rawRelativePath, /*percentDecode=*/true);
        if (!parsed) return fail(400, "Invalid relative path.");
        if (isDirectory) {
            dirSegments = std::move(*parsed);
        } else {
            leafWide = i18n::toWide(parsed->back());
            parsed->pop_back();
            dirSegments = std::move(*parsed);
        }
    } else {
        leafWide = sanitizeFilename(rawFilename);
        if (isDirectory) {
            dirSegments.push_back(i18n::toUtf8(leafWide));
        }
    }

    const bool reserveTopDir =
        destination != "clipboard" &&
        !transferId.empty() &&
        !dirSegments.empty();

    if (destination == "clipboard" && !transferId.empty()) {
        dirSegments.insert(dirSegments.begin(), transferId);
    }

    auto resolveBaseAndCreate = [&](const std::wstring& baseDir) -> bool {
        if (reserveTopDir) {
            std::lock_guard lock(dirReservationMutex_);
            auto resolved = dirReservations_.resolveOrReserve(
                destination,
                transferId,
                dirSegments[0],
                [&](const std::string& candidate) -> transfer_path::DirReserveResult {
                    std::wstring full = fs::join(baseDir, i18n::toWide(candidate));
                    if (CreateDirectoryW(full.c_str(), nullptr)) {
                        return transfer_path::DirReserveResult::Created;
                    }
                    const DWORD createErr = GetLastError();
                    if (createErr == ERROR_ALREADY_EXISTS) {
                        return transfer_path::DirReserveResult::Exists;
                    }
                    return transfer_path::DirReserveResult::Error;
                });
            if (!resolved) {
                return fail(500, "Could not reserve destination directory");
            }
            dirSegments[0] = std::move(*resolved);
        }

        std::wstring targetDir;
        if (!ensureSafeSubdirectories(baseDir, dirSegments, targetDir, err)) {
            if (httpStatus) *httpStatus = 400;
            return false;
        }
        if (isDirectory) {
            out.handle = INVALID_HANDLE_VALUE;
            out.path = std::move(targetDir);
            out.relativePath = transfer_path::joinPosixRelativePath(dirSegments);
            return true;
        }
        if (!createExclusiveFile(targetDir, leafWide, out, err)) {
            if (httpStatus) *httpStatus = 500;
            return false;
        }
        dirSegments.push_back(i18n::toUtf8(fs::filename(out.path)));
        out.relativePath = transfer_path::joinPosixRelativePath(dirSegments);
        return true;
    };

    if (!fixtureDirectory_.empty()) {
        return resolveBaseAndCreate(fixtureDirectory_);
    }

    std::wstring baseDir;
    if (destination == "folder") {
        // Validation runs after SessionUserImpersonation below.
    } else if (destination == "desktop") {
        if (!knownFolder(FOLDERID_Desktop, baseDir, err)) {
            if (httpStatus) *httpStatus = 500;
            return false;
        }
    } else if (destination == "clipboard") {
        if (!clipboardTempDir(baseDir, err)) {
            if (httpStatus) *httpStatus = 500;
            return false;
        }
    } else {
        if (!knownFolder(FOLDERID_Downloads, baseDir, err)) {
            if (httpStatus) *httpStatus = 500;
            return false;
        }
    }

    SessionUserImpersonation impersonate(/*requireInService=*/true);
    if (!impersonate.ok) {
        if (httpStatus) *httpStatus = 500;
        if (err) *err = impersonate.error.empty() ? "Active user session unavailable for clipboard file access." : impersonate.error;
        return false;
    }
    std::wstring acquiredLeaseKey;
    if (destination == "folder") {
        if (!validateFolderDestination(rawDestinationPath, baseDir, err, httpStatus,
                                       /*acquireLease=*/!isDirectory, &acquiredLeaseKey)) {
            return false;
        }
    }
    if (destination == "clipboard") {
        if (!fs::createDirectories(baseDir) || isReparsePoint(baseDir)) {
            return fail(500, "Could not create clipboard directory");
        }
    }

    if (!resolveBaseAndCreate(baseDir)) {
        if (!acquiredLeaseKey.empty()) releaseProbedFolderLease(acquiredLeaseKey);
        return false;
    }
    out.folderLeaseKey = std::move(acquiredLeaseKey);
    if (destination == "clipboard") {
        cleanupStaleClipboardTempFilesInDir(baseDir);
    }
    return true;
}

bool Transfer::listDirectory(const std::string& rawPath, bool showHidden, BrowseListing& out,
                             std::string* err, int* httpStatus) const {
    auto fail = [&](int status, const char* msg) {
        if (httpStatus) *httpStatus = status;
        if (err) *err = msg;
        return false;
    };

    // Resolve known folders BEFORE SessionUserImpersonation: in --service mode
    // knownFolder() calls WTSQueryUserToken(), which requires LocalSystem (SE_TCB_NAME)
    // and fails if the thread is already impersonating the logged-on user.
    struct KnownRootCandidate {
        const char* label;
        const char* kind;
        bool isHome;
        std::wstring path;
    };
    std::vector<KnownRootCandidate> knownCandidates;
    knownCandidates.reserve(4);
    auto resolveKnownRoot = [&](REFKNOWNFOLDERID id, const char* label, const char* kind, bool isHome = false) {
        std::wstring p;
        if (knownFolder(id, p)) {
            knownCandidates.push_back(KnownRootCandidate{label, kind, isHome, std::move(p)});
        }
    };
    resolveKnownRoot(FOLDERID_Profile, "Home", "home", /*isHome=*/true);
    resolveKnownRoot(FOLDERID_Desktop, "Desktop", "desktop");
    resolveKnownRoot(FOLDERID_Downloads, "Downloads", "downloads");
    resolveKnownRoot(FOLDERID_Documents, "Documents", "documents");

    out = {};
    {
        SessionUserImpersonation impersonate(/*requireInService=*/true);
        if (!impersonate.ok) {
            return fail(403, impersonate.error.empty() ? "Active user session unavailable." : impersonate.error.c_str());
        }

        std::wstring homeDir;
        for (const auto& cand : knownCandidates) {
            if (fs::isDirectory(cand.path)) {
                if (cand.isHome) homeDir = cand.path;
                out.roots.push_back(BrowseRoot{cand.label, i18n::toUtf8(cand.path), cand.kind});
            }
        }

        wchar_t drivesBuf[512]{};
        DWORD drivesLen = GetLogicalDriveStringsW(ARRAYSIZE(drivesBuf) - 1, drivesBuf);
        for (const wchar_t* d = drivesBuf; d && *d && (d - drivesBuf) < static_cast<ptrdiff_t>(drivesLen); d += wcslen(d) + 1) {
            UINT dtype = GetDriveTypeW(d);
            if (dtype == DRIVE_FIXED || dtype == DRIVE_REMOVABLE || dtype == DRIVE_REMOTE || dtype == DRIVE_RAMDISK) {
                std::string dp = i18n::toUtf8(d);
                out.roots.push_back(BrowseRoot{dp, dp, "drive"});
            }
        }

        // Enumerate installed WSL distributions from the impersonated user's registry hive.
        HKEY hkcu = nullptr;
        if (RegOpenCurrentUser(KEY_READ, &hkcu) == ERROR_SUCCESS && hkcu) {
            HKEY lxss = nullptr;
            if (RegOpenKeyExW(hkcu, L"Software\\Microsoft\\Windows\\CurrentVersion\\Lxss", 0, KEY_READ, &lxss) == ERROR_SUCCESS && lxss) {
                std::wstring defaultGuid;
                {
                    wchar_t defBuf[128]{};
                    DWORD defSz = sizeof(defBuf);
                    DWORD type = 0;
                    if (RegQueryValueExW(lxss, L"DefaultDistribution", nullptr, &type,
                                         reinterpret_cast<LPBYTE>(defBuf), &defSz) == ERROR_SUCCESS &&
                        type == REG_SZ && defSz >= sizeof(wchar_t)) {
                        defaultGuid.assign(defBuf, wcsnlen(defBuf, defSz / sizeof(wchar_t)));
                    }
                }
                struct WslRootItem {
                    std::wstring name;
                    bool isDefault;
                };
                std::vector<WslRootItem> wslDistros;
                for (DWORD idx = 0; idx < 64; ++idx) {
                    wchar_t subName[128]{};
                    DWORD subLen = ARRAYSIZE(subName);
                    if (RegEnumKeyExW(lxss, idx, subName, &subLen, nullptr, nullptr, nullptr, nullptr) != ERROR_SUCCESS) {
                        break;
                    }
                    HKEY subKey = nullptr;
                    if (RegOpenKeyExW(lxss, subName, 0, KEY_READ, &subKey) != ERROR_SUCCESS || !subKey) continue;
                    wchar_t distBuf[256]{};
                    DWORD distSz = sizeof(distBuf);
                    DWORD type = 0;
                    if (RegQueryValueExW(subKey, L"DistributionName", nullptr, &type,
                                         reinterpret_cast<LPBYTE>(distBuf), &distSz) == ERROR_SUCCESS &&
                        type == REG_SZ && distSz >= sizeof(wchar_t)) {
                        std::wstring dist(distBuf, wcsnlen(distBuf, distSz / sizeof(wchar_t)));
                        if (!dist.empty() &&
                            _wcsicmp(dist.c_str(), L"docker-desktop") != 0 &&
                            _wcsicmp(dist.c_str(), L"docker-desktop-data") != 0) {
                            const bool isDef = !defaultGuid.empty() && _wcsicmp(subName, defaultGuid.c_str()) == 0;
                            wslDistros.push_back(WslRootItem{std::move(dist), isDef});
                        }
                    }
                    RegCloseKey(subKey);
                }
                RegCloseKey(lxss);
                std::sort(wslDistros.begin(), wslDistros.end(), [](const WslRootItem& a, const WslRootItem& b) {
                    if (a.isDefault != b.isDefault) return a.isDefault > b.isDefault;
                    return _wcsicmp(a.name.c_str(), b.name.c_str()) < 0;
                });
                for (const auto& w : wslDistros) {
                    std::string utf8Name = i18n::toUtf8(w.name);
                    std::string wslPath = "\\\\wsl.localhost\\" + utf8Name + "\\";
                    out.roots.push_back(BrowseRoot{"WSL: " + utf8Name, std::move(wslPath), "wsl"});
                }
            }
            RegCloseKey(hkcu);
        }

        std::wstring targetWide;
        if (rawPath.empty()) {
            if (!homeDir.empty()) {
                targetWide = homeDir;
            } else if (!out.roots.empty()) {
                targetWide = i18n::toWide(out.roots[0].path);
            } else {
                return fail(404, "No browsable root directories found.");
            }
        } else {
            if (rawPath.size() > 2048) return fail(400, "Path is too long.");
            for (unsigned char c : rawPath) {
                if (c < 0x20 || c == 0x7F) return fail(400, "Invalid path.");
            }
            targetWide = i18n::toWide(rawPath);
            if (hasWinParentTraversal(targetWide)) return fail(400, "Invalid path.");
        }

        if (targetWide.size() == 2 && fs::isDriveLetter(targetWide[0]) && targetWide[1] == L':') {
            targetWide.push_back(L'\\');
        }
        if (!fs::isAbsolute(targetWide)) return fail(400, "Path must be absolute.");

        std::wstring canonical = fs::canonicalPath(targetWide);
        if (canonical.empty() || !fs::isDirectory(canonical)) {
            const DWORD lastErr = GetLastError();
            if (lastErr == ERROR_ACCESS_DENIED) return fail(403, "Access denied.");
            return fail(404, "Directory not found.");
        }

        std::wstring pattern = fs::join(canonical, L"*");
        WIN32_FIND_DATAW fd{};
        HANDLE hFind = FindFirstFileExW(pattern.c_str(), FindExInfoBasic, &fd, FindExSearchNameMatch, nullptr, FIND_FIRST_EX_LARGE_FETCH);
        if (hFind == INVALID_HANDLE_VALUE) {
            const DWORD lastErr = GetLastError();
            if (lastErr == ERROR_ACCESS_DENIED) return fail(403, "Access denied.");
            if (lastErr != ERROR_FILE_NOT_FOUND && lastErr != ERROR_NO_MORE_FILES) {
                return fail(500, "Could not list directory.");
            }
        } else {
            constexpr size_t kMaxEntries = 5000;
            do {
                if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
                if (!showHidden && (fd.dwFileAttributes & (FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM)) != 0) continue;
                if (out.entries.size() >= kMaxEntries) {
                    out.truncated = true;
                    break;
                }
                const bool isDir = (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0;
                const uint64_t size = isDir ? 0ULL : ((static_cast<uint64_t>(fd.nFileSizeHigh) << 32) | fd.nFileSizeLow);
                const uint64_t ft100ns = (static_cast<uint64_t>(fd.ftLastWriteTime.dwHighDateTime) << 32) | fd.ftLastWriteTime.dwLowDateTime;
                constexpr uint64_t kEpochDiff100ns = 116444736000000000ULL;
                const uint64_t modMs = ft100ns > kEpochDiff100ns ? (ft100ns - kEpochDiff100ns) / 10000ULL : 0ULL;
                std::wstring fullChild = fs::join(canonical, fd.cFileName);
                out.entries.push_back(BrowseEntry{
                    i18n::toUtf8(fd.cFileName),
                    i18n::toUtf8(fullChild),
                    isDir,
                    size,
                    modMs
                });
            } while (FindNextFileW(hFind, &fd));
            FindClose(hFind);
        }

        std::sort(out.entries.begin(), out.entries.end(), [](const BrowseEntry& a, const BrowseEntry& b) {
            if (a.isDir != b.isDir) return a.isDir > b.isDir;
            const size_t n = std::min(a.name.size(), b.name.size());
            for (size_t i = 0; i < n; ++i) {
                unsigned char ca = static_cast<unsigned char>(std::tolower(static_cast<unsigned char>(a.name[i])));
                unsigned char cb = static_cast<unsigned char>(std::tolower(static_cast<unsigned char>(b.name[i])));
                if (ca != cb) return ca < cb;
            }
            return a.name.size() < b.name.size();
        });

        out.path = i18n::toUtf8(canonical);
        if (!fs::isRootPath(canonical)) {
            std::wstring parentW = fs::parentPath(canonical);
            if (!parentW.empty() && _wcsicmp(parentW.c_str(), canonical.c_str()) != 0) {
                out.parent = i18n::toUtf8(parentW);
            }
        }
    }

    // Call registerProbedFolder() AFTER reverting SessionUserImpersonation above,
    // because registerProbedFolder() acquires its own SessionUserImpersonation.
    out.writable = registerProbedFolder(out.path);
    return true;
}

bool Transfer::prepareDownload(const std::string& rawPath, PreparedDownload& out,
                               std::string* err, int* httpStatus) {
    auto fail = [&](int status, const char* msg) {
        if (httpStatus) *httpStatus = status;
        if (err) *err = msg;
        return false;
    };
    if (rawPath.empty() || rawPath.size() > 2048) return fail(400, "Invalid file path.");
    for (unsigned char c : rawPath) {
        if (c < 0x20 || c == 0x7F) return fail(400, "Invalid file path.");
    }
    std::wstring wide = i18n::toWide(rawPath);
    if (!fs::isAbsolute(wide) || hasWinParentTraversal(wide)) return fail(400, "Invalid file path.");

    std::wstring canonical;
    uint64_t size = 0;
    {
        SessionUserImpersonation impersonate(/*requireInService=*/true);
        if (!impersonate.ok) {
            return fail(403, impersonate.error.empty() ? "Active user session unavailable." : impersonate.error.c_str());
        }
        HANDLE h = CreateFileW(wide.c_str(), GENERIC_READ,
                               FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                               nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (h == INVALID_HANDLE_VALUE) {
            const DWORD lastErr = GetLastError();
            if (lastErr == ERROR_ACCESS_DENIED) return fail(403, "Access denied.");
            return fail(404, "File not found.");
        }
        BY_HANDLE_FILE_INFORMATION info{};
        LARGE_INTEGER fileSz{};
        bool okInfo = GetFileInformationByHandle(h, &info) && GetFileSizeEx(h, &fileSz);
        wchar_t finalBuf[MAX_PATH * 4]{};
        DWORD len = GetFinalPathNameByHandleW(h, finalBuf, static_cast<DWORD>(std::size(finalBuf)), FILE_NAME_NORMALIZED);
        CloseHandle(h);
        if (!okInfo || (info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0) {
            return fail(400, "Requested path is not a regular file.");
        }
        if (len == 0 || len >= std::size(finalBuf)) {
            canonical = wide;
        } else {
            canonical.assign(finalBuf, len);
            if (canonical.rfind(L"\\\\?\\UNC\\", 0) == 0) canonical = L"\\\\" + canonical.substr(8);
            else if (canonical.rfind(L"\\\\?\\", 0) == 0) canonical.erase(0, 4);
        }
        size = fileSz.QuadPart >= 0 ? static_cast<uint64_t>(fileSz.QuadPart) : 0ULL;
    }

    std::string token = randomToken();
    std::string name = i18n::toUtf8(fs::filename(canonical));
    {
        std::lock_guard lock(mutex_);
        while (downloads_.size() >= 64) downloads_.erase(downloads_.begin());
        downloads_.emplace_back(token, DownloadEntry{canonical, name});
    }
    out = PreparedDownload{std::move(token), std::move(name), size};
    return true;
}

bool Transfer::createBrowseDirectory(const std::string& rawParentPath, const std::string& rawName,
                                     std::string& outPath, std::string& outName,
                                     std::string* err, int* httpStatus) const {
    auto fail = [&](int status, const char* msg) {
        if (httpStatus) *httpStatus = status;
        if (err) *err = msg;
        return false;
    };
    if (rawParentPath.empty() || rawParentPath.size() > 2048) return fail(400, "Invalid parent folder.");
    if (rawName.empty() || rawName.size() > 255) return fail(400, "Invalid folder name.");
    for (unsigned char c : rawName) {
        if (c < 0x20 || c == 0x7F || c == '/' || c == '\\' || c == ':' || c == '*' ||
            c == '?' || c == '"' || c == '<' || c == '>' || c == '|') {
            return fail(400, "Invalid folder name.");
        }
    }
    std::string trimmed = rawName;
    while (!trimmed.empty() && (trimmed.front() == ' ' || trimmed.front() == '\t')) trimmed.erase(trimmed.begin());
    while (!trimmed.empty() && (trimmed.back() == ' ' || trimmed.back() == '\t' || trimmed.back() == '.')) trimmed.pop_back();
    if (trimmed.empty() || trimmed == "." || trimmed == ".." || transfer_path::isWindowsReservedDeviceName(trimmed)) {
        return fail(400, "Invalid folder name.");
    }

    SessionUserImpersonation impersonate(/*requireInService=*/true);
    if (!impersonate.ok) {
        return fail(403, impersonate.error.empty() ? "Active user session unavailable." : impersonate.error.c_str());
    }
    std::wstring parentCanon;
    if (!canonicalizeRealDirectory(i18n::toWide(rawParentPath), parentCanon)) {
        return fail(400, "Invalid parent folder.");
    }
    std::wstring target = fs::join(parentCanon, i18n::toWide(trimmed));
    if (!CreateDirectoryW(target.c_str(), nullptr)) {
        const DWORD lastErr = GetLastError();
        if (lastErr == ERROR_ALREADY_EXISTS) return fail(409, "A folder or file with that name already exists.");
        if (lastErr == ERROR_ACCESS_DENIED) return fail(403, "Access denied.");
        return fail(500, "Could not create folder.");
    }
    outPath = i18n::toUtf8(target);
    outName = trimmed;
    return true;
}

std::optional<Transfer::DownloadEntry> Transfer::lookupDownload(const std::string& token) const {
    std::lock_guard lock(mutex_);
    for (const auto& [key, entry] : downloads_) {
        if (key == token) {
            if (fs::isRegularFile(entry.path)) return entry;
            return std::nullopt;
        }
    }
    return std::nullopt;
}

bool Transfer::openDownloadHandle(const std::string& token, DownloadEntry& outEntry, HANDLE& outHandle) const {
    outHandle = INVALID_HANDLE_VALUE;
    DownloadEntry found;
    {
        std::lock_guard lock(mutex_);
        bool matched = false;
        for (const auto& [key, entry] : downloads_) {
            if (key == token) {
                found = entry;
                matched = true;
                break;
            }
        }
        if (!matched) return false;
    }

    SessionUserImpersonation impersonate(/*requireInService=*/false);
    if (!impersonate.ok) return false;
    HANDLE h = CreateFileW(
        found.path.c_str(),
        GENERIC_READ,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        nullptr,
        OPEN_EXISTING,
        FILE_ATTRIBUTE_NORMAL | FILE_FLAG_SEQUENTIAL_SCAN,
        nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    BY_HANDLE_FILE_INFORMATION info{};
    if (!GetFileInformationByHandle(h, &info) || (info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0) {
        CloseHandle(h);
        return false;
    }
    outEntry = std::move(found);
    outHandle = h;
    return true;
}

} // namespace tv
