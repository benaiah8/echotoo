import UIKit
import Capacitor
import FirebaseCore
import GoogleSignIn
import UserNotifications

private extension Notification.Name {
    static let capacitorDidRegisterForRemoteNotifications = Notification.Name(
        rawValue: "capacitorDidRegisterForRemoteNotifications"
    )
    static let capacitorDidFailToRegisterForRemoteNotifications = Notification.Name(
        rawValue: "capacitorDidFailToRegisterForRemoteNotifications"
    )
    /// Name observed by `@capacitor-firebase/messaging` (see Capawesome iOS setup).
    static let firebaseMessagingDidReceiveRemoteNotification = Notification.Name(
        rawValue: "didReceiveRemoteNotification"
    )
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        if FirebaseApp.app() == nil {
            FirebaseApp.configure()
        }
        UNUserNotificationCenter.current().delegate = self
        #if ECHOTOO_IOS_STABILITY_DIAGNOSTICS
        EchoStabilityStore.shared.noteNativeLaunch()
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(noteStabilityMemoryWarning),
            name: UIApplication.didReceiveMemoryWarningNotification,
            object: nil
        )
        #endif
        return true
    }

    @objc private func noteStabilityMemoryWarning() {
        #if ECHOTOO_IOS_STABILITY_DIAGNOSTICS
        EchoStabilityStore.shared.record(kind: "memory_warning", detail: [
            "source": "native_app",
        ])
        #endif
    }

    /// Foreground: no system banner/sound — Capacitor `pushNotificationReceived` drives in-app banner.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([])
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
        EchoStabilityStore.shared.record(kind: "app_background", detail: [:])
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
        EchoStabilityStore.shared.record(kind: "app_foreground", detail: [:])
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(
            name: .capacitorDidRegisterForRemoteNotifications,
            object: deviceToken
        )
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(
            name: .capacitorDidFailToRegisterForRemoteNotifications,
            object: error
        )
    }

    func application(
        _ application: UIApplication,
        didReceiveRemoteNotification userInfo: [AnyHashable: Any],
        fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
    ) {
        NotificationCenter.default.post(
            name: .firebaseMessagingDidReceiveRemoteNotification,
            object: completionHandler,
            userInfo: userInfo
        )
        completionHandler(.newData)
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Native Google Sign-In must see its callback before Capacitor. Only consume the URL
        // when GIDSignIn handles it. EchoToo OAuth (com.echotoo.app) and every other scheme
        // still go through ApplicationDelegateProxy. Do not log the URL.
        let googleScheme = url.scheme?.hasPrefix("com.googleusercontent.apps.") == true
        if GIDSignIn.sharedInstance.handle(url) {
            if googleScheme {
                NSLog("GOOGLE_AUTH native_callback handled=1")
            }
            return true
        }
        if googleScheme {
            NSLog("GOOGLE_AUTH native_callback handled=0")
        }
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
