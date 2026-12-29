// StonkRadar.app lives beside Start StonkRadar.command in the release folder.
// The command starts the server and opens the browser. Reuse it on later clicks.
import AppKit
import Foundation

let dashboard = "http://127.0.0.1:8788/"
let launchFile = Bundle.main.bundleURL.deletingLastPathComponent()
    .appendingPathComponent("Start StonkRadar.command")

func isStonkRadar(_ payload: Data) -> Bool {
    guard let json = try? JSONSerialization.jsonObject(with: payload) as? [String: Any]
    else { return false }
    return json["app"] as? String == "StonkRadar"
}

func healthResponse() -> Data {
    // A loopback-only request. Do not consult curlrc, follow redirects or use proxies.
    let task = Process()
    let result = Pipe()
    task.executableURL = URL(fileURLWithPath: "/usr/bin/curl")
    task.arguments = ["--disable", "--silent", "--fail", "--noproxy", "*",
                      "--max-time", "1.2", "--max-filesize", "4096", dashboard + "health"]
    task.standardOutput = result
    do { try task.run() } catch { return Data() }
    let payload = result.fileHandleForReading.readDataToEndOfFile()
    task.waitUntilExit()
    return task.terminationStatus == 0 ? payload : Data()
}

func openArguments(_ response: Data) -> [String] {
    if isStonkRadar(response) { return [dashboard] }
    return ["-g", "-a", "Terminal", launchFile.path]
}

func report(_ detail: String) -> Never {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    let alert = NSAlert()
    alert.messageText = "StonkRadar couldn’t open"
    alert.informativeText = detail
    app.activate(ignoringOtherApps: true)
    alert.runModal()
    exit(1)
}

// Local checks do not start Terminal, the server or a browser.
if CommandLine.arguments.contains("--self-test") {
    let example = Data(#"{"app":"StonkRadar","version":1}"#.utf8)
    let other = Data(#"{"app":"Other","message":"StonkRadar"}"#.utf8)
    let terminal = ["-g", "-a", "Terminal", launchFile.path]
    guard openArguments(example) == [dashboard], openArguments(other) == terminal,
          openArguments(Data()) == terminal,
          FileManager.default.isExecutableFile(atPath: launchFile.path),
          let icon = Bundle.main.url(forResource: "StonkRadar", withExtension: "icns"),
          let image = NSImage(contentsOf: icon), image.isValid else { exit(1) }
    print("OK — local routing, executable command and icon")
    print(launchFile.path)
    exit(0)
}

let arguments = openArguments(healthResponse())
if CommandLine.arguments.contains("--dry-run") {
    print(["/usr/bin/open"] + arguments)
    exit(0)
}
if arguments.count > 1 && !FileManager.default.isExecutableFile(atPath: launchFile.path) {
    report("Keep StonkRadar.app beside Start StonkRadar.command in the complete StonkRadar folder.")
}
let opener = Process()
opener.executableURL = URL(fileURLWithPath: "/usr/bin/open")
opener.arguments = arguments
do { try opener.run() } catch { report(error.localizedDescription) }
opener.waitUntilExit()
if opener.terminationStatus != 0 {
    report("Open Start StonkRadar.command in the StonkRadar folder to view the server messages.")
}
