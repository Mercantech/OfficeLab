using System;
using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using Microsoft.Win32;

public static class OfficeLabSsh
{
    // Nothing from the URL is passed through to OpenSSH.
    public static string Resolve(string[] args, string windowsTarget)
    {
        if (args.Length != 1) return null;
        switch (args[0])
        {
            case "officelab-ssh://connect/mainhost": return "MainHost";
            case "officelab-ssh://connect/bigmachine": return "bigmachine";
            case "officelab-ssh://connect/mags-laptop": return "OLC-Laptop";
            case "officelab-ssh://connect/mags-pc":
                const string octet = @"(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])";
                return windowsTarget != null && Regex.IsMatch(windowsTarget,
                    @"\A[A-Za-z_][A-Za-z0-9_.-]{0,63}@(?:" + octet + @"\.){3}" + octet + @"\z")
                    ? windowsTarget : null;
            default: return null;
        }
    }

    [STAThread]
    private static void Main(string[] args)
    {
        const string key = @"HKEY_CURRENT_USER\Software\Classes\officelab-ssh";
        const string title = "OfficeLab · SSH";
        string target = Resolve(args, Registry.GetValue(key, "WindowsTarget", null) as string);
        if (target == null) return;

        if (MessageBox.Show("Åbn en SSH-terminal til " + target + "?", title,
            MessageBoxButtons.OKCancel, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2)
            != DialogResult.OK) return;

        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = Path.Combine(Environment.SystemDirectory, @"OpenSSH\ssh.exe"),
                Arguments = "-o ClearAllForwardings=yes -o ForwardAgent=no " + target,
                UseShellExecute = false,
                CreateNoWindow = false,
                WorkingDirectory = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)
            });
        }
        catch (System.ComponentModel.Win32Exception)
        {
            MessageBox.Show("Kunne ikke åbne Windows OpenSSH.", title, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
