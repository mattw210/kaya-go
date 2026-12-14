import SwiftUI

@main
struct KayaGoApp: App {
    var body: some Scene {
        WindowGroup {
            ZStack {
                Color(red: 16 / 255.0, green: 18 / 255.0, blue: 22 / 255.0)
                    .ignoresSafeArea()
                GoWebView()
                    .ignoresSafeArea()
            }
            .preferredColorScheme(.dark)
        }
    }
}
