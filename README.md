# Cook Meal Reminders for Android

Open the installed app, tap **Enable reminders**, and allow notifications. On Android 12 and newer, use **Alarm settings** to allow **Cook Meal Reminders** under Alarms & reminders for precise timing. If you grant it later through Android Settings, turn the reminders off and on again in the app.

Use **Send test notification** to check delivery. Local reminders run Sunday to Friday at 11:00 p.m., using the device time zone. The app schedules 16 weeks ahead and refreshes that window each time you open it. Tap **Open WhatsApp** on a reminder to open the prefilled draft in WhatsApp. Choose the cook's group and confirm Send. Android's share sheet is the fallback when the direct WhatsApp link is unavailable.

Select a day and tap **Edit weekly meal, prep and link** to customize the Hinglish meal and add an optional HTTPS YouTube video URL. Changes are saved on the phone and applied to the draft and scheduled reminders.

Use **Skip tomorrow** to skip one reminder, or **Snooze 15 min** on the notification. **Adjust servings for this date** changes roti and paratha counts only for the selected date. **Preview the week** shows upcoming meals, notes, links, and exceptions.

The **11 PM meal reminders** notification category uses a distinct bundled alert. Android notification volume and Do Not Disturb settings control its playback.

There is no account, calendar import, push server, paid API, or Accessibility permission.

## Build a standalone APK

Install Node.js 22, JDK 17, Android SDK 36, NDK 27.1.12297006 and CMake 3.31.6. Set JAVA_HOME and ANDROID_HOME. On Windows, use a short local build path outside OneDrive. After Expo prebuild, point cmake.dir in android/local.properties to the CMake 3.31.6 installation.

```powershell
npm ci
npx expo prebuild --platform android --no-install
Set-Location android
.\gradlew.bat :app:assembleRelease '-PreactNativeArchitectures=arm64-v8a,armeabi-v7a'
```

The APK is generated at android/app/build/outputs/apk/release/app-release.apk using the generated Expo project's local signing configuration.
