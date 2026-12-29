import UIKit
import WebKit
import Capacitor

class ZKTBridgeViewController: CAPBridgeViewController {

    // Faz 2 (local bundle): the app boots from the packaged web root, so the old
    // reachability-driven loading machinery (NWPathMonitor, offline page, first-launch
    // retries, isLoading KVO) is gone — a local load cannot fail for network reasons.
    // Offline behavior lives entirely in the web layer now; freshness comes from the
    // Capgo updater. This controller only registers custom plugins, manages the
    // back-gesture policy and forwards safe-area changes to SafeAreaPlugin.

    private let safeAreaPlugin = SafeAreaPlugin()

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NativeAudioPlugin())
        bridge?.registerPluginInstance(SlamDetectorPlugin())
        bridge?.registerPluginInstance(MagnetDetectorPlugin())
        bridge?.registerPluginInstance(NativeCalendarPlugin())
        bridge?.registerPluginInstance(MediaSaverPlugin())
        bridge?.registerPluginInstance(safeAreaPlugin)
        bridge?.registerPluginInstance(LandscapeHoldPlugin())

        // The page itself never rubber-bands (feedback 2.0). The web layer asks for the
        // same with `overscroll-behavior: none` on html/body, but WebKit only honours that
        // from iOS 16 and this app still runs on 15. Only the document's own scroll view
        // is touched here: inner scroll areas (lists, sheets) are separate child scroll
        // views in WKWebView and keep their normal bounce.
        webView?.scrollView.bounces = false
        webView?.scrollView.alwaysBounceVertical = false
        webView?.scrollView.alwaysBounceHorizontal = false

        // Back gesture toggle: Capacitor posts this notification on every decidePolicyFor.
        // We do NOT override WKNavigationDelegate, because Capacitor's WebViewDelegationHandler
        // manages webView.isOpaque restore — overriding it produces a black screen.
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleNavigationPolicy(_:)),
            name: .capacitorDecidePolicyForNavigationAction,
            object: nil
        )
    }

    // Capacitor builds this from Info.plist, which allows an iPhone portrait only.
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        return LandscapeHoldPlugin.isOn ? .landscape : super.supportedInterfaceOrientations
    }

    // WebKit can leave env(safe-area-inset-*) at 0 for the whole session; the web
    // layer takes UIKit's value from SafeAreaPlugin instead (see that file).
    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        safeAreaPlugin.insetsDidChange()
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    // MARK: - Navigation Policy (back gesture toggle)

    @objc private func handleNavigationPolicy(_ notification: Notification) {
        guard let action = notification.object as? WKNavigationAction,
              let url = action.request.url else { return }

        // Disable the native back gesture inside the app itself (it conflicts with the
        // JS SwipeBackIndicator): both the local shell (capacitor://localhost /
        // https://localhost) and in-webview zktimer.app pages (one-time /native-migrate
        // bridge). Enable it on genuinely external pages so users can always escape.
        let host = url.host ?? ""
        let isAppSurface = host == "localhost" || host.contains("zktimer.app")
        webView?.allowsBackForwardNavigationGestures = !isAppSurface
    }
}
