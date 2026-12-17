import Capacitor
import AVKit

#if canImport(MochiStreamCore)
import MochiStreamCore

@objc(MochiStreamPlugin)
public class MochiStreamPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MochiStreamPlugin"
    public let jsName = "MochiStream"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "streamTorrent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopTorrent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "playTorrent", returnType: CAPPluginReturnPromise)
    ]
    private var generation: UInt64 = 0
    private var session: [String: Any]?
    private var playerController: MochiNativePlayer?

    private func trusted(_ call: CAPPluginCall) -> Bool {
        guard let origin = bridge?.webView?.url, origin.scheme == "capacitor", origin.host == "localhost", origin.port == nil else {
            call.reject("Native streaming is available only to the bundled Mochi app."); return false
        }
        return true
    }
    @objc func streamTorrent(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.trusted(call) else { return }
            guard let hash = call.getString("hash"), hash.range(of: "^[a-fA-F0-9]{40}$", options: .regularExpression) != nil else {call.reject("Invalid torrent request.");return}
            let request = MochiNextRequest(); self.generation = request; self.session = nil
            DispatchQueue.global(qos: .userInitiated).async {
                guard let output = hash.withCString({ MochiStartRequest(UnsafeMutablePointer(mutating: $0), request) }) else {call.reject("Native engine returned no response.");return}
                let json = String(cString: output); MochiFree(output)
                guard let data = json.data(using: .utf8), var result = try? JSONSerialization.jsonObject(with: data) as? [String:Any] else {call.reject("Invalid native engine response.");return}
                DispatchQueue.main.async {
                    guard request == self.generation else {call.reject("Torrent startup superseded.");return}
                    if let error = result["error"] as? String {call.reject(error);return}
                    result["base"] = result["url"]; self.session = result; call.resolve(result)
                }
            }
        }
    }
    @objc func stopTorrent(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.trusted(call) else {return}
            let request = MochiNextRequest(); self.generation = request; self.session = nil
            DispatchQueue.global(qos: .userInitiated).async {MochiStopRequest(request);call.resolve()}
        }
    }
    @objc func playTorrent(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.trusted(call) else {return}
            guard let presenter = self.bridge?.viewController, presenter.presentedViewController == nil,
                presenter.viewIfLoaded?.window != nil, self.playerController == nil, let session = self.session,
                let index = call.getInt("index"), let token = session["token"] as? String, token == call.getString("token"),
                let files = session["files"] as? [[String:Any]], files.contains(where: {($0["index"] as? Int) == index}),
                let base = session["url"] as? String, let url = URL(string: base + "/?index=\(index)&token=\(token)") else {call.reject("Select an active torrent first.");return}
            let controller = MochiNativePlayer(); controller.player = AVPlayer(url: url)
            let resume = call.getDouble("resume") ?? 0
            if resume.isFinite && resume > 0 {controller.player?.seek(to: CMTime(seconds: min(resume,604800), preferredTimescale: 600))}
            controller.onClose = { [weak self, weak controller] in
                let seconds = controller?.player?.currentTime().seconds ?? 0
                let duration = controller?.player?.currentItem?.duration.seconds ?? 0
                controller?.player?.pause(); controller?.player = nil; self?.playerController = nil
                call.resolve(["seconds":seconds.isFinite ? seconds : 0,"duration":duration.isFinite ? duration : 0])
            }
            self.playerController = controller
            presenter.present(controller, animated: true) {controller.player?.play()}
        }
    }
}
private class MochiNativePlayer: AVPlayerViewController {
    var onClose: (() -> Void)?
    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || presentingViewController == nil {let finish = onClose;onClose = nil;finish?()}
    }
}
#endif

class MochiBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        #if canImport(MochiStreamCore)
        bridge?.registerPluginInstance(MochiStreamPlugin())
        #endif
    }
}
