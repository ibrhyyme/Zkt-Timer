import Capacitor
import UIKit

/// Lays an iPhone's window on its side while Streamer Mode is on, so a TV mirroring the phone
/// shows a wide picture. AppDelegate and ZKTBridgeViewController read `isOn` for the orientations
/// they allow. Nothing is stored: the app always opens upright.
@objc(LandscapeHoldPlugin)
public class LandscapeHoldPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LandscapeHoldPlugin"
    public let jsName = "LandscapeHold"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "hold", returnType: CAPPluginReturnPromise),
    ]

    /// Read and written on the main thread. Never true on an iPad.
    static private(set) var isOn = false

    @objc func hold(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            // iOS 15 has no public way to turn the window: the web layer keeps its own CSS turn.
            guard #available(iOS 16.0, *),
                  UIDevice.current.userInterfaceIdiom == .phone,
                  let controller = self.bridge?.viewController,
                  let scene = controller.view.window?.windowScene else {
                call.unavailable("LandscapeHold needs an iPhone with iOS 16")
                return
            }
            LandscapeHoldPlugin.isOn = on
            controller.setNeedsUpdateOfSupportedInterfaceOrientations()
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: on ? .landscape : .portrait)) { error in
                print("[ZKT] LandscapeHold: \(error)")
            }
            call.resolve()
        }
    }
}
