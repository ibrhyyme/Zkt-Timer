import Capacitor
import UIKit

/// Gives the web layer the safe-area insets UIKit already knows.
///
/// WKWebView sometimes starts a page with env(safe-area-inset-*) at 0 and never
/// corrects it (WebKit bug 191872, open since iOS 12; Capacitor creates the web
/// view with a zero frame, the classic trigger). The header then sits under the
/// status bar and the bottom row under the home indicator until the app is
/// relaunched. UIKit's own value is right, so the web layer reads it from here
/// and writes --safe-area-inset-* itself, as Capacitor's SystemBars already does
/// on Android.
@objc(SafeAreaPlugin)
public class SafeAreaPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SafeAreaPlugin"
    public let jsName = "SafeArea"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getInsets", returnType: CAPPluginReturnPromise),
    ]

    @objc func getInsets(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(self.currentInsets())
        }
    }

    /// Called by ZKTBridgeViewController on the main thread whenever UIKit
    /// changes the insets (first layout after launch, iPad rotation).
    func insetsDidChange() {
        guard bridge != nil else { return }
        notifyListeners("change", data: currentInsets())
    }

    private func currentInsets() -> [String: Any] {
        let insets = bridge?.viewController?.view.safeAreaInsets ?? .zero
        return [
            "top": Double(insets.top),
            "right": Double(insets.right),
            "bottom": Double(insets.bottom),
            "left": Double(insets.left),
        ]
    }
}
