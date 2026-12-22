using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Rewards")]
[assembly: System.Reflection.AssemblyDescription("Rewards Panel launcher")]
[assembly: System.Reflection.AssemblyProduct("Rewards Panel")]

internal sealed class RewardsLauncher : Form
{
    private const int WebViewSetupFailed = 10;
    private const int ChromiumSetupFailed = 11;
    private const int DesktopStartFailed = 12;
    private readonly string root;
    private readonly string logPath;
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    private static bool DarkMode()
    {
        try
        {
            return Convert.ToInt32(Microsoft.Win32.Registry.GetValue(
                @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
                "AppsUseLightTheme", 1) ?? 1) == 0;
        }
        catch (Exception) { return false; }
    }

    private readonly bool dark = DarkMode();
    private readonly Label heading = new Label();
    private readonly Label status = new Label();
    private readonly Label percentage = new Label();
    private readonly ProgressBar progress = new ProgressBar();
    private readonly FlowLayoutPanel actions = new FlowLayoutPanel();
    private readonly Button openLog;
    private readonly Button useChromium;
    private readonly Button recovery;
    private string failureLog;
    private readonly object logLock = new object();
    private bool retryWithChromium;

    internal RewardsLauncher(string root)
    {
        this.root = root;
        logPath = Path.Combine(root, "logs", "launcher.log");
        Text = "启动 Rewards 面板";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        ControlBox = false;
        MaximizeBox = false;
        MinimizeBox = false;
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        Font = new Font("Microsoft YaHei UI", 9);
        ClientSize = new Size(576, 170);
        if (!SystemInformation.HighContrast)
        {
            BackColor = dark ? Color.FromArgb(31, 38, 51) : Color.FromArgb(246, 248, 252);
            ForeColor = dark ? Color.WhiteSmoke : Color.FromArgb(23, 39, 59);
        }
        var logo = new PictureBox { Image = Icon.ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom,
                                    Location = new Point(24, 18), Size = new Size(30, 30) };
        heading.Font = new Font(Font.FontFamily, 12, FontStyle.Bold);
        heading.AutoSize = true;
        heading.Location = new Point(62, 21);
        status.Location = new Point(24, 62);
        status.Size = new Size(528, 48);
        status.AutoEllipsis = true;
        status.UseMnemonic = false;

        progress.AccessibleName = "下载进度";
        progress.Location = new Point(24, 119);
        progress.Size = new Size(464, 8);
        progress.MarqueeAnimationSpeed = 28;
        percentage.Location = new Point(498, 111);
        percentage.Size = new Size(54, 24);
        percentage.TextAlign = ContentAlignment.MiddleRight;

        actions.Location = new Point(24, 116);
        actions.Size = new Size(536, 50);
        actions.WrapContents = true;
        actions.Visible = false;
        AddAction("重试", 74, (sender, args) => StartPreparation(retryWithChromium));
        openLog = AddAction("打开日志", 86, (sender, args) => OpenLog());
        useChromium = AddAction("用 Chromium 启动", 132, (sender, args) => StartPreparation(true));
        recovery = AddAction("定位恢复工具", 116, (sender, args) => LocateRecovery());
        AddAction("关闭", 64, (sender, args) => Close());

        Controls.AddRange(new Control[] { logo, heading, status, progress, percentage, actions });
        ResumeLayout(true);
        ShowStatus("正在检查启动环境…");
        Shown += (sender, args) => StartPreparation(false);
    }

    private Button AddAction(string label, int width, EventHandler click)
    {
        var button = new Button
        {
            Text = label,
            Size = new Size(width, 32),
            Margin = new Padding(0, 0, 8, 8)
        };
        if (!SystemInformation.HighContrast)
        {
            bool primary = actions.Controls.Count == 0;
            button.FlatStyle = FlatStyle.Flat;
            button.BackColor = primary ? Color.FromArgb(23, 94, 192) :
                (dark ? Color.FromArgb(49, 59, 76) : Color.White);
            button.ForeColor = primary ? Color.White : ForeColor;
            button.FlatAppearance.BorderSize = primary ? 0 : 1;
            button.FlatAppearance.BorderColor = dark ? Color.FromArgb(72, 86, 106) : Color.FromArgb(210, 219, 232);
        }
        button.Click += click;
        actions.Controls.Add(button);
        return button;
    }

    private async void StartPreparation(bool useBrowserWindow)
    {
        retryWithChromium = useBrowserWindow;
        failureLog = logPath;
        actions.Visible = false;
        ShowStatus("正在检查启动环境…");

        try
        {
            int result = await Task.Run(() => Prepare(useBrowserWindow));
            if (result == 0)
            {
                Close();
                return;
            }

            if (result == DesktopStartFailed)
            {
                failureLog = Path.Combine(root, "logs", "desktop-startup.log");
                ShowFailure("面板未能确认启动。若窗口仍未出现，请重试或查看桌面日志。", !useBrowserWindow);
            }
            else if (result == WebViewSetupFailed)
                ShowFailure("WebView2 配置失败。可以重试、查看日志，或用 Chromium 打开面板。", true);
            else if (result == ChromiumSetupFailed)
                ShowFailure("Chromium 配置失败。请检查网络，或打开日志查看详情。", false);
            else
                ShowFailure("启动失败。请打开日志查看详情。", false);
        }
        catch (Exception error)
        {
            ShowFailure(error.Message, false);
        }
    }

    private void ShowStatus(string message)
    {
        status.Text = message;
        heading.Text = "正在启动 Rewards Panel";
        progress.Visible = true;
        progress.Style = ProgressBarStyle.Marquee;
        percentage.Text = "";
    }

    private void ShowFailure(string message, bool canUseChromium)
    {
        status.Text = message;
        heading.Text = "Rewards Panel 未能启动";
        progress.Visible = false;
        percentage.Text = "";
        useChromium.Visible = canUseChromium;
        openLog.Enabled = File.Exists(failureLog);
        recovery.Visible = File.Exists(Path.Combine(root, "updates", "rollback.zip"))
            && File.Exists(Path.Combine(root, "Restore-Previous.exe"));
        actions.Visible = true;
        actions.Controls[0].Focus();
    }

    private void LocateRecovery()
    {
        var tool = Path.Combine(root, "Restore-Previous.exe");
        try
        {
            Process.Start(Path.Combine(Environment.SystemDirectory, "explorer.exe"), "/select,\"" + tool + "\"");
            MessageBox.Show(this, "请先关闭启动器、面板和定时守护，再双击选中的 Restore-Previous.exe。\n输入 YES 确认恢复程序文件。账号和会话保留在 data 目录。",
                "恢复上一版", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
        catch (Exception)
        {
            MessageBox.Show(this, "请手动打开程序目录，查找 " + tool);
        }
    }

    private void OpenLog()
    {
        try
        {
            Process.Start(new ProcessStartInfo(failureLog) { UseShellExecute = true });
        }
        catch (Exception)
        {
            MessageBox.Show(this, "无法打开日志文件。\n\n" + failureLog,
                "Rewards 启动日志", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    private int Prepare(bool useBrowserWindow)
    {
        var python = Path.Combine(root, "runtime", "python", "python.exe");
        var script = Path.Combine(root, "portable_launcher.py");
        if (!File.Exists(python) || !File.Exists(script))
            throw new InvalidOperationException("启动文件不完整，请完整解压 ZIP 后重试。");

        Directory.CreateDirectory(Path.GetDirectoryName(logPath));
        using (var log = new StreamWriter(logPath, true, new UTF8Encoding(false)))
        using (var process = new Process())
        {
            log.WriteLine("\n[{0:yyyy-MM-dd HH:mm:ss}] Rewards 启动", DateTime.Now);
            log.Flush();

            var arguments = "-X utf8 -u \"" + script + "\" --interactive";
            if (useBrowserWindow)
                arguments += " --use-chromium";
            process.StartInfo = new ProcessStartInfo(python, arguments)
            {
                WorkingDirectory = root,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };
            process.OutputDataReceived += (sender, args) => HandleLine(log, args.Data, true);
            process.ErrorDataReceived += (sender, args) => HandleLine(log, args.Data, false);
            process.Start();
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            process.WaitForExit();
            return process.ExitCode;
        }
    }

    private void HandleLine(StreamWriter log, string line, bool containsStatus)
    {
        if (line == null)
            return;
        lock (logLock)
        {
            log.WriteLine(line);
            log.Flush();
        }

        if (containsStatus && (line.StartsWith("STATUS ", StringComparison.Ordinal) ||
                line.StartsWith("DOWNLOAD ", StringComparison.Ordinal) ||
                line.StartsWith("PROGRESS ", StringComparison.Ordinal)))
            BeginInvoke((Action)(() => UpdateProgress(line)));
    }

    private void UpdateProgress(string line)
    {
        int delimiter = line.IndexOf(' ');
        string value = line.Substring(delimiter + 1);
        switch (line.Substring(0, delimiter))
        {
            case "STATUS":
                ShowStatus(value);
                break;
            case "DOWNLOAD":
                status.Text = "正在下载 " + value;
                progress.Style = ProgressBarStyle.Continuous;
                progress.Value = 0;
                percentage.Text = "0%";
                break;
            case "PROGRESS":
                int amount;
                if (progress.Style == ProgressBarStyle.Continuous && int.TryParse(value, out amount) &&
                    amount >= 0 && amount <= progress.Maximum)
                {
                    progress.Value = amount;
                    percentage.Text = amount + "%";
                }
                break;
        }
    }

    [STAThread]
    private static void Main()
    {
        var root = AppDomain.CurrentDomain.BaseDirectory;
        var canonicalPath = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar).ToUpperInvariant();
        string mutexName;
        using (var hash = SHA256.Create())
            mutexName = @"Local\RewardsLauncher-" + BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(canonicalPath)));

        bool first;
        using (var guard = new Mutex(true, mutexName, out first))
        {
            if (!first)
                return;
            try
            {
                SetProcessDPIAware();
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new RewardsLauncher(root));
            }
            finally
            {
                guard.ReleaseMutex();
            }
        }
    }
}
