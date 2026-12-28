param(
  [string]$Mode = 'windows',
  [string]$PrinterName = '',
  [string]$ComPort = '',
  [int]$BaudRate = 9600,
  [string]$FilePath = ''
)

$ErrorActionPreference = 'Stop'

if (-not $FilePath) { throw 'FilePath is required.' }
if (-not (Test-Path -LiteralPath $FilePath)) { throw 'Print payload file was not found.' }

if ($Mode -eq 'windows') {
  if (-not $PrinterName) { throw 'PrinterName is required.' }
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.ComponentModel;

public static class ShopiQRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DOCINFO {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  private static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);

  [DllImport("winspool.drv", SetLastError = true)]
  private static extern bool ClosePrinter(IntPtr hPrinter);

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  private static extern bool StartDocPrinter(IntPtr hPrinter, int level, ref DOCINFO di);

  [DllImport("winspool.drv", SetLastError = true)]
  private static extern bool EndDocPrinter(IntPtr hPrinter);

  [DllImport("winspool.drv", SetLastError = true)]
  private static extern bool StartPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.drv", SetLastError = true)]
  private static extern bool EndPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.drv", SetLastError = true)]
  private static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);

  public static void Send(string printerName, byte[] bytes) {
    IntPtr printer = IntPtr.Zero;
    IntPtr unmanaged = IntPtr.Zero;
    try {
      if (!OpenPrinter(printerName, out printer, IntPtr.Zero)) {
        throw new Win32Exception(Marshal.GetLastWin32Error(), "OpenPrinter failed for printer '" + printerName + "'.");
      }
      DOCINFO di = new DOCINFO();
      di.pDocName = "ShopiQ Receipt";
      di.pDataType = "RAW";
      if (!StartDocPrinter(printer, 1, ref di)) {
        throw new Win32Exception(Marshal.GetLastWin32Error(), "StartDocPrinter failed.");
      }
      try {
        if (!StartPagePrinter(printer)) {
          throw new Win32Exception(Marshal.GetLastWin32Error(), "StartPagePrinter failed.");
        }
        try {
          unmanaged = Marshal.AllocCoTaskMem(bytes.Length);
          Marshal.Copy(bytes, 0, unmanaged, bytes.Length);
          int written = 0;
          if (!WritePrinter(printer, unmanaged, bytes.Length, out written)) {
            throw new Win32Exception(Marshal.GetLastWin32Error(), "WritePrinter failed.");
          }
          if (written != bytes.Length) {
            throw new Exception("WritePrinter wrote " + written + " of " + bytes.Length + " bytes.");
          }
        } finally {
          EndPagePrinter(printer);
        }
      } finally {
        EndDocPrinter(printer);
      }
    } finally {
      if (unmanaged != IntPtr.Zero) {
        Marshal.FreeCoTaskMem(unmanaged);
      }
      if (printer != IntPtr.Zero) {
        ClosePrinter(printer);
      }
    }
  }
}
"@
  $bytes = [System.IO.File]::ReadAllBytes($FilePath)
  [ShopiQRawPrinter]::Send($PrinterName, $bytes)
  Write-Output 'OK'
  exit 0
}

if ($Mode -eq 'serial') {
  if (-not $ComPort) { throw 'ComPort is required.' }
  $bytes = [System.IO.File]::ReadAllBytes($FilePath)
  $port = New-Object System.IO.Ports.SerialPort $ComPort, $BaudRate, ([System.IO.Ports.Parity]::None), 8, ([System.IO.Ports.StopBits]::One)
  try {
    $port.Open()
    $port.Write($bytes, 0, $bytes.Length)
    Start-Sleep -Milliseconds 400
  } finally {
    if ($port.IsOpen) { $port.Close() }
    $port.Dispose()
  }
  Write-Output 'OK'
  exit 0
}

throw "Unsupported mode: $Mode"
