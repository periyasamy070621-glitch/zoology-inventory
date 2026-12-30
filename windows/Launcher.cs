using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;

namespace ZoologyLabInventory
{
    static class Program
    {
        private const string MutexName = @"Global\ZoologyLabInventory_GACSalem7";
        private static Mutex appMutex;

        [STAThread]
        static void Main()
        {
            bool createdNew;
            appMutex = new Mutex(true, MutexName, out createdNew);

            string appDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "Zoology Lab Inventory"
            );
            string urlFile = Path.Combine(appDataDir, "active_url.txt");

            if (!createdNew)
            {
                // Already running: focus/open existing instance in browser app window
                TryOpenExistingInstance(urlFile);
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            using (TrayAppContext ctx = new TrayAppContext(appDataDir, urlFile))
            {
                if (ctx.Start())
                {
                    Application.Run(ctx);
                }
            }

            GC.KeepAlive(appMutex);
        }

        private static void TryOpenExistingInstance(string urlFile)
        {
            try
            {
                if (File.Exists(urlFile))
                {
                    string existingUrl = File.ReadAllText(urlFile).Trim();
                    if (existingUrl.StartsWith("http://127.0.0.1:"))
                    {
                        BrowserHelper.OpenAppWindow(existingUrl);
                        return;
                    }
                }
            }
            catch
            {
                // Ignore read/launch failures and show friendly message
            }

            MessageBox.Show(
                "Zoology Laboratory Inventory Management System is already running in the system tray.",
                "Zoology Lab Inventory",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information
            );
        }
    }

    static class BrowserHelper
    {
        private static string FindChromiumBrowser()
        {
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string pfx86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

            string[] candidates = new string[]
            {
                Path.Combine(pfx86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(local, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(pfx86, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(local, @"Google\Chrome\Application\chrome.exe")
            };

            for (int i = 0; i < candidates.Length; i++)
            {
                if (!string.IsNullOrEmpty(candidates[i]) && File.Exists(candidates[i]))
                {
                    return candidates[i];
                }
            }
            return null;
        }

        public static void OpenAppWindow(string url)
        {
            string browser = FindChromiumBrowser();
            if (browser != null)
            {
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = browser;
                    psi.Arguments = "--app=\"" + url + "\" --window-size=1280,800 --disable-background-networking --no-first-run --new-window";
                    psi.UseShellExecute = false;
                    Process.Start(psi);
                    return;
                }
                catch
                {
                    // Fall back to default system browser
                }
            }

            try
            {
                ProcessStartInfo fallback = new ProcessStartInfo();
                fallback.FileName = url;
                fallback.UseShellExecute = true;
                Process.Start(fallback);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Unable to open browser window.\n\nPlease open: " + url + "\n\n" + ex.Message,
                    "Zoology Lab Inventory",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
            }
        }
    }

    sealed class TrayAppContext : ApplicationContext
    {
        private readonly string appDataDir;
        private readonly string dataDir;
        private readonly string urlFile;
        private Process serverProcess;
        private NotifyIcon trayIcon;
        private string activeUrl;
        private string startupError;
        private bool isExiting;

        public TrayAppContext(string appDataDir, string urlFile)
        {
            this.appDataDir = appDataDir;
            this.dataDir = Path.Combine(appDataDir, "data");
            this.urlFile = urlFile;
        }

        public bool Start()
        {
            try
            {
                if (!Directory.Exists(dataDir))
                {
                    Directory.CreateDirectory(dataDir);
                }

                string appRoot = AppDomain.CurrentDomain.BaseDirectory;
                string nodeExe = Path.Combine(appRoot, "runtime", "node.exe");
                string runnerScript = Path.Combine(appRoot, "server", "runner.cjs");
                string staticDir = Path.Combine(appRoot, "dist");

                if (!File.Exists(nodeExe) || !File.Exists(runnerScript))
                {
                    MessageBox.Show(
                        "Application runtime files are missing. Please reinstall Zoology Lab Inventory.",
                        "Startup Error — Zoology Lab Inventory",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return false;
                }

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = nodeExe;
                psi.Arguments = "\"" + runnerScript + "\"";
                psi.WorkingDirectory = appRoot;
                psi.CreateNoWindow = true;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                psi.UseShellExecute = false;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.RedirectStandardInput = true;
                psi.EnvironmentVariables["ZOOLOGY_DATA_DIR"] = dataDir;
                psi.EnvironmentVariables["ZOOLOGY_STATIC_DIR"] = staticDir;
                psi.EnvironmentVariables["ZOOLOGY_EMBEDDED"] = "1";
                psi.EnvironmentVariables["NODE_ENV"] = "production";

                ManualResetEvent readyEvent = new ManualResetEvent(false);

                serverProcess = new Process();
                serverProcess.StartInfo = psi;
                serverProcess.EnableRaisingEvents = true;
                serverProcess.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e)
                {
                    if (string.IsNullOrEmpty(e.Data)) return;
                    if (e.Data.StartsWith("APP_URL="))
                    {
                        activeUrl = e.Data.Substring("APP_URL=".Length).Trim();
                        readyEvent.Set();
                    }
                };
                serverProcess.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
                {
                    if (string.IsNullOrEmpty(e.Data)) return;
                    if (e.Data.StartsWith("STARTUP_ERROR="))
                    {
                        startupError = e.Data.Substring("STARTUP_ERROR=".Length).Trim();
                        readyEvent.Set();
                    }
                };
                serverProcess.Exited += delegate(object sender, EventArgs e)
                {
                    readyEvent.Set();
                };

                serverProcess.Start();
                serverProcess.BeginOutputReadLine();
                serverProcess.BeginErrorReadLine();

                bool signaled = readyEvent.WaitOne(15000);
                if (!signaled || string.IsNullOrEmpty(activeUrl))
                {
                    StopServer();
                    string detail = !string.IsNullOrEmpty(startupError)
                        ? startupError
                        : "The local server did not start in time.";
                    MessageBox.Show(
                        "Unable to start Zoology Laboratory Inventory Management System.\n\n" + detail,
                        "Startup Error — Zoology Lab Inventory",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return false;
                }

                WaitForHealth(activeUrl, 8000);

                try
                {
                    File.WriteAllText(urlFile, activeUrl);
                }
                catch
                {
                    // non-fatal
                }

                SetupTrayIcon(appRoot);
                BrowserHelper.OpenAppWindow(activeUrl);
                return true;
            }
            catch (Exception ex)
            {
                StopServer();
                MessageBox.Show(
                    "Startup error: " + ex.Message,
                    "Startup Error — Zoology Lab Inventory",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return false;
            }
        }

        private void WaitForHealth(string baseUrl, int timeoutMs)
        {
            Stopwatch sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/health");
                    req.Timeout = 1000;
                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    {
                        if (resp.StatusCode == HttpStatusCode.OK)
                        {
                            return;
                        }
                    }
                }
                catch
                {
                    Thread.Sleep(150);
                }
            }
        }

        private void SetupTrayIcon(string appRoot)
        {
            Icon appIcon = SystemIcons.Application;
            string icoPath = Path.Combine(appRoot, "icon.ico");
            if (File.Exists(icoPath))
            {
                try
                {
                    appIcon = new Icon(icoPath);
                }
                catch
                {
                    appIcon = SystemIcons.Application;
                }
            }

            ContextMenu menu = new ContextMenu();
            MenuItem openItem = new MenuItem("Open Zoology Lab Inventory", delegate { OpenWindow(); });
            openItem.DefaultItem = true;
            MenuItem dataItem = new MenuItem("Open Data Folder", delegate { OpenDataFolder(); });
            MenuItem exitItem = new MenuItem("Exit", delegate { ExitApplication(); });

            menu.MenuItems.Add(openItem);
            menu.MenuItems.Add(dataItem);
            menu.MenuItems.Add(new MenuItem("-"));
            menu.MenuItems.Add(exitItem);

            trayIcon = new NotifyIcon();
            trayIcon.Icon = appIcon;
            trayIcon.Text = "Zoology Lab Inventory";
            trayIcon.ContextMenu = menu;
            trayIcon.Visible = true;
            trayIcon.DoubleClick += delegate { OpenWindow(); };
        }

        private void OpenWindow()
        {
            if (!string.IsNullOrEmpty(activeUrl))
            {
                BrowserHelper.OpenAppWindow(activeUrl);
            }
        }

        private void OpenDataFolder()
        {
            try
            {
                if (!Directory.Exists(dataDir))
                {
                    Directory.CreateDirectory(dataDir);
                }
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = dataDir;
                psi.UseShellExecute = true;
                Process.Start(psi);
            }
            catch
            {
                // ignore
            }
        }

        private void StopServer()
        {
            if (serverProcess == null) return;
            try
            {
                if (!serverProcess.HasExited)
                {
                    try
                    {
                        serverProcess.StandardInput.Close();
                    }
                    catch
                    {
                        // ignore
                    }

                    if (!serverProcess.WaitForExit(2000))
                    {
                        serverProcess.Kill();
                    }
                }
            }
            catch
            {
                // ignore
            }
            finally
            {
                try
                {
                    serverProcess.Dispose();
                }
                catch
                {
                    // ignore
                }
                serverProcess = null;
            }
        }

        private void ExitApplication()
        {
            if (isExiting) return;
            isExiting = true;

            try
            {
                if (File.Exists(urlFile))
                {
                    File.Delete(urlFile);
                }
            }
            catch
            {
                // ignore
            }

            if (trayIcon != null)
            {
                trayIcon.Visible = false;
                trayIcon.Dispose();
                trayIcon = null;
            }

            StopServer();
            ExitThread();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                ExitApplication();
            }
            base.Dispose(disposing);
        }
    }
}
