import Capacitor
import Photos
import UIKit

/// Saves a video file the app wrote into the photo library.
///
/// Asks for add-only access: the app never reads the library, so the prompt only covers
/// adding to it (NSPhotoLibraryAddUsageDescription).
@objc(MediaSaverPlugin)
public class MediaSaverPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MediaSaverPlugin"
    public let jsName = "MediaSaver"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveVideo", returnType: CAPPluginReturnPromise),
    ]

    /// Only proves the plugin exists in this binary; an older binary rejects the call.
    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": true])
    }

    @objc func saveVideo(_ call: CAPPluginCall) {
        guard let path = call.getString("path"), let url = URL(string: path), url.isFileURL else {
            call.reject("path is required")
            return
        }
        // For a missing or unsupported file the change request below is nil, and performChanges
        // would still report success with nothing saved.
        guard UIVideoAtPathIsCompatibleWithSavedPhotosAlbum(url.path) else {
            call.reject("file cannot be saved")
            return
        }

        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                call.reject("denied", "denied")
                return
            }
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: url)
            }) { ok, error in
                if ok {
                    call.resolve(["saved": true])
                } else {
                    call.reject(error?.localizedDescription ?? "save failed")
                }
            }
        }
    }
}
