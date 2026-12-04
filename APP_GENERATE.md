# BestBill App Generation & Google Play Store Release Guide (`APP_GENERATE.md`)

Complete engineering reference for generating signed **Google Play Store App Bundles (`.aab`)**, building **Direct Testing/Website APKs (`.apk`)**, managing upload keys, and publishing **BestBill POS (`com.bestbill.pos`)** under an **Organization** Google Play Console account.

---

## 1. Dual-Channel Release Architecture

This workspace (`d:\BestBill-apk` on branch `google/Play-Store`) supports two isolated build targets from the same codebase:

| Channel | Script | Build Flag | Output File | Signing | Intended Use |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Play Store** | `.\build_aab.ps1` | `VITE_BUILD_TARGET=playstore` | `BestBill_PlayStore_v1.22.aab` | Signed release upload key (`keystore.properties`) | Play Console Internal Testing & Production |
| **Testing / Website** | `.\build_apk.ps1` | *(unset / default)* | `BestBill_Setup_v1.0.1.apk` | Android debug key | Direct APK installs, customer demos, quick QA |

> [!IMPORTANT]
> Both scripts compile `d:\BestBill-apk\frontend` into `frontend/dist` and sync into `frontend/android/app/src/main/assets/public`. Running `build_apk.ps1` builds without `VITE_BUILD_TARGET=playstore`; running `build_aab.ps1` always forces `VITE_BUILD_TARGET=playstore` during its Vite build and cleans up `$env:VITE_BUILD_TARGET` when finished.

```mermaid
flowchart LR
    Src["React Frontend (frontend/src)"] --> Choice{"Target Channel"}
    Choice -->|"VITE_BUILD_TARGET=playstore"| PlayWeb["Vite Dist (B2B Play Copy)"]
    Choice -->|"Default Build"| ApkWeb["Vite Dist (Direct APK Copy)"]
    PlayWeb --> CapPlay["npx cap sync android"]
    ApkWeb --> CapApk["npx cap sync android"]
    Keys["D:/BestBill-keys/bestbill-upload.jks + keystore.properties"] --> GradleAAB["./gradlew.bat clean bundleRelease"]
    CapPlay --> GradleAAB
    GradleAAB --> AAB["BestBill_PlayStore_v1.22.aab"]
    CapApk --> GradleAPK["./gradlew.bat clean assembleDebug"]
    GradleAPK --> APK["BestBill_Setup_v1.0.1.apk"]
    AAB --> Play["Google Play Console (Internal Test -> Production)"]
    APK --> Direct["Direct Sideload / Website Download"]
```

---

## 2. Environment, SDK & Project Configuration

All required compilers and SDKs are pre-bundled inside the workspace so builds do not depend on global system installs:

- **Application ID**: `com.bestbill.pos` (`frontend/android/app/build.gradle`)
- **Current Version**: `versionCode 22`, `versionName "1.22"` (`frontend/android/app/build.gradle`)
- **Android SDK Targets** (`frontend/android/variables.gradle`):
  - `minSdkVersion = 24` (Android 7.0+)
  - `compileSdkVersion = 36`
  - `targetSdkVersion = 36` (meets Play Store API 35+ mandate)
- **Bundled JDK 21**: `d:\BestBill-apk\sdk\jdk-21` (required by AGP `8.13.0` & Gradle `8.14.3`)
- **Bundled Android SDK**: `d:\BestBill-apk\sdk\android-sdk`
- **Git Branch**: `google/Play-Store` (keeps Play Store release packaging separate from `main` while allowing cleanly cherry-picking/merging features)

---

## 3. Signing Keystore Architecture & Security

Google Play uses **Play App Signing**:
1. Google Play holds your final **App Signing Key** on Google's infrastructure.
2. Your local `.jks` file acts as your **Upload Key** used to sign `.aab` uploads.
3. All signing secrets are excluded from git via `.gitignore` (`*.aab`, `*.jks`, `*.keystore`, `frontend/android/keystore.properties`).

### Keystore Files (Outside Git Workspace)
- **Upload Keystore**: `D:\BestBill-keys\bestbill-upload.jks` (`PKCS12`, `RSA 2048-bit`, 10,000-day validity, alias `bestbill-upload`)
- **Gradle Signing Properties (gitignored)**: `d:\BestBill-apk\frontend\android\keystore.properties`
- **Credentials Backup Note**: `D:\BestBill-keys\KEYSTORE_CREDENTIALS.txt`

> [!CAUTION]
> **Back Up Your Upload Key Immediately**:
> Copy `D:\BestBill-keys\bestbill-upload.jks` and the credentials in `KEYSTORE_CREDENTIALS.txt` to an encrypted password manager or private cloud backup, then delete the plaintext `.txt` file once saved. Losing the upload key blocks direct updates in Play Console until you complete an Upload Key Reset request with Google Play Support.

### Changing the Upload Keystore Password to Your Own Private Password
You can change the password on `bestbill-upload.jks` anytime without changing the cryptographic key or breaking Play Store updates:

```powershell
# 1. Change keystore password (will prompt for current password from KEYSTORE_CREDENTIALS.txt, then new password)
d:\BestBill-apk\sdk\jdk-21\bin\keytool.exe -storepasswd -keystore D:\BestBill-keys\bestbill-upload.jks

# 2. Change key alias password to match (recommended for PKCS12)
d:\BestBill-apk\sdk\jdk-21\bin\keytool.exe -keypasswd -alias bestbill-upload -keystore D:\BestBill-keys\bestbill-upload.jks

# 3. Re-link keystore.properties without regenerating the .jks (choose 'Y' when prompted to link existing keystore)
.\setup_playstore_keystore.ps1
```

---

## 4. Generating the Signed Play Store `.aab`

### Option A: One-Command AAB Generation (Recommended)
Run from `d:\BestBill-apk` in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File d:\BestBill-apk\build_aab.ps1
```

What `build_aab.ps1` automatically does:
1. Validates `d:\BestBill-apk\frontend\android\keystore.properties` exists.
2. Reads `versionName` dynamically from `frontend/android/app/build.gradle`.
3. Sets `JAVA_HOME` (`d:\BestBill-apk\sdk\jdk-21`), `ANDROID_HOME` (`d:\BestBill-apk\sdk\android-sdk`), and creates `frontend\android\local.properties` if absent.
4. Sets `$env:VITE_BUILD_TARGET = "playstore"` and runs `npm run build` in `frontend`.
5. Runs `npx cap sync android` in `frontend`.
6. Runs `.\gradlew.bat clean bundleRelease --no-daemon` in `frontend\android`.
7. Copies the signed bundle to `d:\BestBill-apk\BestBill_PlayStore_v<versionName>.aab` and clears `$env:VITE_BUILD_TARGET` in its `finally` block.

### Option B: Manual Step-by-Step Build & Signature Check
```powershell
# Step 1: Set SDK environment
$env:JAVA_HOME = "d:\BestBill-apk\sdk\jdk-21"
$env:ANDROID_HOME = "d:\BestBill-apk\sdk\android-sdk"
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"

# Step 2: Build Play Store web bundle & sync Capacitor
cd d:\BestBill-apk\frontend
$env:VITE_BUILD_TARGET = "playstore"
npm run build
npx cap sync android
Remove-Item Env:VITE_BUILD_TARGET -ErrorAction SilentlyContinue

# Step 3: Compile signed release bundle
cd d:\BestBill-apk\frontend\android
.\gradlew.bat clean bundleRelease --no-daemon

# Step 4: Copy to root & verify upload signature
Copy-Item "d:\BestBill-apk\frontend\android\app\build\outputs\bundle\release\app-release.aab" "d:\BestBill-apk\BestBill_PlayStore_v1.22.aab" -Force
d:\BestBill-apk\sdk\jdk-21\bin\jarsigner.exe -verify -verbose -certs d:\BestBill-apk\BestBill_PlayStore_v1.22.aab
```

---

## 5. Generating the Testing / Website APK

When you want a direct `.apk` for quick testing or website distribution (no Play Store bundle wording):

```powershell
powershell -ExecutionPolicy Bypass -File d:\BestBill-apk\build_apk.ps1
```

Output: `d:\BestBill-apk\BestBill_Setup_v1.0.1.apk` (defined in [APK_BUILD_GUIDE.md](file:///d:/BestBill-apk/APK_BUILD_GUIDE.md)).

---

## 6. Play Store Build Compliance Changes in the App

### A. B2B Enterprise Copy Without Google Play Billing
Your existing offline/organization license key activation system remains active (no Play Billing SDK is integrated). When `VITE_BUILD_TARGET=playstore` is set:
- [Login.jsx](file:///d:/BestBill-apk/frontend/src/pages/Login.jsx): Expired evaluation screen displays `"Activation Required"` and `"Your evaluation period has ended. Enter your organization license key or contact your BestBill administrator."` instead of consumer `"Plan Expired"` / `"renew your subscription"` wording.
- [Dashboard.jsx](file:///d:/BestBill-apk/frontend/src/pages/Dashboard.jsx) & [translations.js](file:///d:/BestBill-apk/frontend/src/i18n/translations.js) (English & Marathi): Replaces `"subscription"`, `"upgrade"`, and `"renew"` labels with `"Active Organization License"`, `"Evaluation"`, `"30-Day License"`, `"Annual License"`, and `"Enterprise"`.
- [Layout.jsx](file:///d:/BestBill-apk/frontend/src/components/Layout.jsx): Locked feature toasts (`Kitchen KOT` / `Inventory`) and offline verification banners instruct staff to contact their `"BestBill administrator"`.

### B. Android 12+ Bluetooth & Location Permission Scoping
Play Console flags apps requesting `ACCESS_FINE_LOCATION` or legacy Bluetooth permissions on modern Android unless scoped properly:
- [AndroidManifest.xml](file:///d:/BestBill-apk/frontend/android/app/src/main/AndroidManifest.xml):
  - `BLUETOOTH`, `BLUETOOTH_ADMIN`, `ACCESS_FINE_LOCATION`, and `ACCESS_COARSE_LOCATION` are capped at `android:maxSdkVersion="30"` (with `tools:replace="android:maxSdkVersion"` so `cordova-plugin-bluetooth-serial` cannot strip the cap during manifest merge).
  - `BLUETOOTH_CONNECT` and `BLUETOOTH_SCAN` (`android:usesPermissionFlags="neverForLocation"`) cover Android 12+ thermal printers without Location access.
  - `<uses-feature android:name="android.hardware.bluetooth" android:required="false" />` prevents Play Store from filtering out tablets/devices without Bluetooth hardware.
- [MainActivity.java](file:///d:/BestBill-apk/frontend/android/app/src/main/java/com/bestbill/pos/MainActivity.java): `checkAndRequestBluetoothPermissions()` only requests Location permissions when `Build.VERSION.SDK_INT <= Build.VERSION_CODES.R` (Android 11 and below).

### C. In-App Account & Data Deletion
To comply with Google Play's User Data & Account Deletion policy:
- [localDb.js](file:///d:/BestBill-apk/frontend/src/db/localDb.js) exports `clearAllLocalData()`, which cancels pending save timers, closes the active `sql.js` DB handle (`db = null` so `beforeunload` cannot re-write stale state), deletes `bestbill.db` from native Capacitor storage (`Directory.Data` and `Directory.Documents`), and clears cached `localStorage` session/DB entries.
- [Layout.jsx](file:///d:/BestBill-apk/frontend/src/components/Layout.jsx) displays **Delete Account & Data** in the sidebar for owner/admin users with a two-step [ConfirmModal.jsx](file:///d:/BestBill-apk/frontend/src/components/ConfirmModal.jsx) confirmation before erasing data and reloading cleanly to login/registration.

---

## 7. Google Play Console Launch Flow (Organization Account)

Because your developer account type is **Organization**, Google Play **does not** require the 12-tester / 14-day closed testing waiting period required for new personal accounts.

### Step-by-Step Submission Flow

1. **Create App in Play Console**:
   - App name: **BestBill** (or your finalized Play Store title)
   - Default language: English (India) / English (US)
   - App type: **App**, Free
2. **Enrol in Play App Signing**:
   - Automatically configured when you upload your first `.aab` under **Testing -> Internal testing** (or Release).
3. **Upload `.aab` to Internal Testing First**:
   - Upload `d:\BestBill-apk\BestBill_PlayStore_v1.22.aab`.
   - Add your own team emails as Internal Testers, open the Play Console opt-in link on a physical Android 12+ device, install from Play Store, and verify:
     - First-launch registration creates hotel profile + default tables/menu
     - Bluetooth thermal printing prompts only for **Nearby devices** (no Location prompt)
     - **Delete Account & Data** wipes local records cleanly
4. **Complete Play Console "App content" Declarations**:
   - **Privacy Policy**: Publish an HTTPS Privacy Policy page on your website covering local SQLite POS storage, optional cloud sync, Bluetooth printer discovery (`neverForLocation`), and customer receipt data, and paste its URL here. Also publish a matching public Web Account Deletion URL describing the in-app **Delete Account & Data** flow or support contact.
   - **App Access**: Choose *"All or some functionality in my app is restricted"*. Provide clear reviewer instructions showing how to register a fresh outlet OR sign in with test credentials + a test organization license key so reviewers can open Table Dashboard, Menu, and Profile screens without getting stuck.
   - **Advertising ID**: Select **No** (the app does not display ads or include ad SDKs).
   - **Data Safety**: Declare:
     - Optional data collected/stored: Business/Owner Name, Email, Phone Number, Address (App functionality & account management), Order/Billing records, Device ID (used only for license binding/fraud prevention), and optional cloud backup/sync encryption in transit (`HTTPS`).
     - In-app deletion supported: **Yes** (**Delete Account & Data** inside the sidebar).
   - **Content Rating (IARC)** & **Target Audience**: Ages **18+** / Business Utility (not aimed at children).
   - **Financial Features**: Declare that BestBill POS does not provide banking, lending, crypto, or in-app digital purchases.
5. **Promote Internal Testing -> Production**:
   - Upload phone screenshots (and optional 7-inch/10-inch tablet screenshots since POS users often run BestBill on Android tablets!), 512×512 PNG App Icon, and 1024×500 Feature Graphic.
   - Once all Play Console checklist items show green checkmarks, promote your verified Internal Testing release directly to **Production** for Google review (typically 2–7 days for a new Organization app).

---

## 8. Version Bumps for Future Play Store Updates

Play Console strictly rejects any `.aab` whose `versionCode` was already uploaded on any track (even Internal Testing). Before running `.\build_aab.ps1` for a new update:

1. Open [build.gradle](file:///d:/BestBill-apk/frontend/android/app/build.gradle).
2. Increment both fields:
   ```groovy
   versionCode 23       // Always increment integer by +1 for every upload
   versionName "1.23"   // Outputs BestBill_PlayStore_v1.23.aab
   ```
3. Run `.\build_aab.ps1` and upload the newly generated `BestBill_PlayStore_v1.23.aab`.

---

## 9. Troubleshooting

- **`keystore.properties` missing error in `build_aab.ps1`**: Run `.\setup_playstore_keystore.ps1` (choose `Y` if linking `D:\BestBill-keys\bestbill-upload.jks`).
- **`jlink executable does not exist` or Java version mismatch**: Always keep `JAVA_HOME` pointed to `d:\BestBill-apk\sdk\jdk-21` (handled automatically by `build_aab.ps1` and `build_apk.ps1`).
- **`Version code 22 has already been used` in Play Console**: Increment `versionCode` in `frontend/android/app/build.gradle` and rerun `.\build_aab.ps1`.
- **Consumer subscription text accidentally appears in `.aab`**: Make sure you built using `.\build_aab.ps1` (or set `$env:VITE_BUILD_TARGET = "playstore"` before `npm run build` + `npx cap sync android`).
- **Workspace `.aiexclude` policy**: Licensing internals (`localLicenseService.js`, `localRouter.js`, `supabaseClient.js`, `Profile.jsx`, `.env*`, `HARDWARE_LICENSING_ARCHITECTURE.md`, `LICENSE_AND_PASSCODES_GUIDE.md`) are protected by `.aiexclude` and must not be inspected or edited by AI assistants.
