using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace KayaGoDesktop
{
    static class Program
    {
        private const int PreferredPort = 41927;
        private static volatile bool _running = true;
        private static readonly Dictionary<string, byte[]> Assets = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        private static readonly Dictionary<string, string> MimeTypes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" },
            { ".css",  "text/css; charset=utf-8" },
            { ".js",   "application/javascript; charset=utf-8" },
            { ".ico",  "image/x-icon" },
            { ".svg",  "image/svg+xml" },
            { ".png",  "image/png" },
            { ".json", "application/json; charset=utf-8" }
        };

        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            bool createdNew;
            using (var mutex = new Mutex(true, "Local\\KayaGo_OfflineDesktopApp_SingleInstance", out createdNew))
            {
                if (!createdNew)
                {
                    // Already running: just bring up/open window pointing to existing local server
                    LaunchAppWindow("http://127.0.0.1:" + PreferredPort + "/", false);
                    return;
                }

                LoadEmbeddedAssets();

                TcpListener listener = StartLoopbackServer();
                if (listener == null)
                {
                    MessageBox.Show(
                        "Không thể khởi động máy chủ nội bộ cho Kaya Go.",
                        "Kaya Go",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                int port = ((IPEndPoint)listener.LocalEndpoint).Port;
                string url = "http://127.0.0.1:" + port + "/";

                Thread serverThread = new Thread(() => ServeLoop(listener))
                {
                    IsBackground = true
                };
                serverThread.Start();

                try
                {
                    LaunchAppWindow(url, true);
                }
                finally
                {
                    _running = false;
                    try { listener.Stop(); } catch { }
                }
            }
        }

        private static void LoadEmbeddedAssets()
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            string[] names = asm.GetManifestResourceNames();
            foreach (string resName in names)
            {
                using (Stream s = asm.GetManifestResourceStream(resName))
                {
                    if (s == null) continue;
                    using (MemoryStream ms = new MemoryStream())
                    {
                        s.CopyTo(ms);
                        // Resource identifiers are passed as /index.html, /css/style.css, /js/app.js, etc.
                        string key = resName.StartsWith("/") ? resName : "/" + resName;
                        Assets[key] = ms.ToArray();
                    }
                }
            }
        }

        private static TcpListener StartLoopbackServer()
        {
            // Try fixed preferred port first so localStorage persists cleanly across sessions
            try
            {
                var fixedListener = new TcpListener(IPAddress.Loopback, PreferredPort);
                fixedListener.Start();
                return fixedListener;
            }
            catch
            {
                // Fallback to any OS-assigned free port
                try
                {
                    var dynamicListener = new TcpListener(IPAddress.Loopback, 0);
                    dynamicListener.Start();
                    return dynamicListener;
                }
                catch
                {
                    return null;
                }
            }
        }

        private static void ServeLoop(TcpListener listener)
        {
            while (_running)
            {
                try
                {
                    TcpClient client = listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(_ => HandleClient(client));
                }
                catch (SocketException)
                {
                    if (!_running) break;
                }
                catch
                {
                    if (!_running) break;
                }
            }
        }

        private static void HandleClient(TcpClient client)
        {
            using (client)
            {
                try
                {
                    client.ReceiveTimeout = 3000;
                    client.SendTimeout = 3000;
                    NetworkStream stream = client.GetStream();
                    using (StreamReader reader = new StreamReader(stream, Encoding.ASCII, false, 1024, true))
                    {
                        string requestLine = reader.ReadLine();
                        if (string.IsNullOrEmpty(requestLine)) return;

                        // Drain HTTP headers
                        string line;
                        while (!string.IsNullOrEmpty(line = reader.ReadLine())) { }

                        string[] parts = requestLine.Split(' ');
                        if (parts.Length < 2) return;

                        string method = parts[0].ToUpperInvariant();
                        string rawPath = parts[1];
                        int qIdx = rawPath.IndexOf('?');
                        if (qIdx >= 0) rawPath = rawPath.Substring(0, qIdx);
                        if (rawPath == "/" || string.IsNullOrEmpty(rawPath)) rawPath = "/index.html";

                        byte[] body;
                        if (Assets.TryGetValue(rawPath, out body))
                        {
                            string ext = Path.GetExtension(rawPath);
                            string mime;
                            if (!MimeTypes.TryGetValue(ext, out mime))
                                mime = "application/octet-stream";

                            string header =
                                "HTTP/1.1 200 OK\r\n" +
                                "Content-Type: " + mime + "\r\n" +
                                "Content-Length: " + body.Length + "\r\n" +
                                "Cache-Control: no-cache\r\n" +
                                "Connection: close\r\n\r\n";

                            byte[] headerBytes = Encoding.ASCII.GetBytes(header);
                            stream.Write(headerBytes, 0, headerBytes.Length);
                            if (method != "HEAD")
                            {
                                stream.Write(body, 0, body.Length);
                            }
                        }
                        else
                        {
                            byte[] notFound = Encoding.UTF8.GetBytes("Not Found");
                            string header =
                                "HTTP/1.1 404 Not Found\r\n" +
                                "Content-Type: text/plain; charset=utf-8\r\n" +
                                "Content-Length: " + notFound.Length + "\r\n" +
                                "Connection: close\r\n\r\n";
                            byte[] headerBytes = Encoding.ASCII.GetBytes(header);
                            stream.Write(headerBytes, 0, headerBytes.Length);
                            if (method != "HEAD")
                            {
                                stream.Write(notFound, 0, notFound.Length);
                            }
                        }
                        stream.Flush();
                    }
                }
                catch
                {
                    // Ignore client disconnect errors
                }
            }
        }

        private static string FindAppBrowser()
        {
            string[] candidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Google\Chrome\Application\chrome.exe")
            };

            foreach (string path in candidates)
            {
                if (!string.IsNullOrEmpty(path) && File.Exists(path))
                    return path;
            }
            return null;
        }

        private static void LaunchAppWindow(string url, bool waitForClose)
        {
            string browser = FindAppBrowser();
            if (!string.IsNullOrEmpty(browser))
            {
                string profileDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "KayaGo",
                    "AppProfile"
                );
                Directory.CreateDirectory(profileDir);

                string args =
                    "--app=\"" + url + "\" " +
                    "--user-data-dir=\"" + profileDir + "\" " +
                    "--window-size=1340,880 " +
                    "--no-first-run " +
                    "--no-default-browser-check " +
                    "--disable-sync " +
                    "--disable-extensions";

                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = browser,
                    Arguments = args,
                    UseShellExecute = false
                };

                using (Process proc = Process.Start(psi))
                {
                    if (waitForClose && proc != null)
                    {
                        proc.WaitForExit();
                    }
                }
            }
            else
            {
                // Fallback: open in system default browser
                Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
                if (waitForClose)
                {
                    MessageBox.Show(
                        "Kaya Go đang chạy trên trình duyệt mặc định.\nNhấn OK khi bạn muốn đóng hoàn toàn ứng dụng.",
                        "Kaya Go — Đang chạy offline",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Information
                    );
                }
            }
        }
    }
}
