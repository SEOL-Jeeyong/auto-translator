param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('list', 'set', 'restore')]
  [string]$Action,
  [string]$Label = '',
  [string]$DeviceId = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class WinAudioDevice {
    public string Id { get; set; }
    public string Name { get; set; }
    public bool IsDefault { get; set; }
}

public static class WinAudioPolicy {
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumerator {}

    [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")]
    private class PolicyConfigClient {}

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator {
        int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IMMDeviceCollection ppDevices);
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    }

    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceCollection {
        int GetCount(out uint pcDevices);
        int Item(uint nDevice, out IMMDevice ppDevice);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice {
        int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
        int OpenPropertyStore(int stgmAccess, out IPropertyStore ppProperties);
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
    }

    [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore {
        int GetCount(out uint cProps);
        int GetAt(uint iProp, out PropertyKey pkey);
        int GetValue(ref PropertyKey key, out PropVariant pv);
    }

    [Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPolicyConfig {
        int GetMixFormat(string pszDeviceName, IntPtr ppFormat);
        int GetDeviceFormat(string pszDeviceName, int bDefault, IntPtr ppFormat);
        int ResetDeviceFormat(string pszDeviceName);
        int SetDeviceFormat(string pszDeviceName, IntPtr pEndpointFormat, IntPtr mixFormat);
        int GetProcessingPeriod(string pszDeviceName, int bDefault, IntPtr pmftDefaultPeriod, IntPtr pmftMinimumPeriod);
        int SetProcessingPeriod(string pszDeviceName, IntPtr pmftPeriod);
        int GetShareMode(string pszDeviceName, IntPtr pMode);
        int SetShareMode(string pszDeviceName, IntPtr mode);
        int GetPropertyValue(string pszDeviceName, int bFxStore, IntPtr key, IntPtr pv);
        int SetPropertyValue(string pszDeviceName, int bFxStore, IntPtr key, IntPtr pv);
        int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, int role);
        int SetEndpointVisibility(string pszDeviceName, int bVisible);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PropertyKey {
        public Guid fmtid;
        public uint pid;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct PropVariant {
        [FieldOffset(0)] public short vt;
        [FieldOffset(8)] public IntPtr ptr;
    }

    private static PropertyKey PKEY_Device_FriendlyName = new PropertyKey {
        fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"),
        pid = 14
    };

    private static string GetName(IMMDevice dev) {
        IPropertyStore store;
        dev.OpenPropertyStore(0, out store);
        PropVariant pv;
        store.GetValue(ref PKEY_Device_FriendlyName, out pv);
        return pv.ptr != IntPtr.Zero ? Marshal.PtrToStringUni(pv.ptr) : "";
    }

    public static List<WinAudioDevice> ListCaptureDevices() {
        var result = new List<WinAudioDevice>();
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
        IMMDevice defDev;
        string defId = "";
        if (enumerator.GetDefaultAudioEndpoint(1, 0, out defDev) == 0 && defDev != null) {
            defDev.GetId(out defId);
        }
        IMMDeviceCollection col;
        enumerator.EnumAudioEndpoints(1, 1, out col); // eCapture=1, DEVICE_STATE_ACTIVE=1
        uint count;
        col.GetCount(out count);
        for (uint i = 0; i < count; i++) {
            IMMDevice d;
            col.Item(i, out d);
            string id;
            d.GetId(out id);
            result.Add(new WinAudioDevice {
                Id = id,
                Name = GetName(d),
                IsDefault = (id == defId)
            });
        }
        return result;
    }

    public static int SetDefaultCaptureDevice(string deviceId) {
        var policy = (IPolicyConfig)(new PolicyConfigClient());
        int hr0 = policy.SetDefaultEndpoint(deviceId, 0); // eConsole
        int hr1 = policy.SetDefaultEndpoint(deviceId, 1); // eMultimedia
        int hr2 = policy.SetDefaultEndpoint(deviceId, 2); // eCommunications
        return (hr0 == 0 && hr1 == 0 && hr2 == 0) ? 0 : (hr0 != 0 ? hr0 : (hr1 != 0 ? hr1 : hr2));
    }
}
"@

function Normalize-MicName([string]$name) {
  if (-not $name) { return '' }
  $s = $name.Trim()
  # 브라우저 접두어(기본값 - , 통신 - , Default - , Communications - ) 제거
  $s = $s -replace '^(기본값|통신|Default|Communications)\s*-\s*', ''
  # 브라우저가 끝에 붙이는 USB VID:PID (예: (046d:082d)) 제거
  $s = $s -replace '\s*\([0-9a-fA-F]{4}:[0-9a-fA-F]{4}\)\s*$', ''
  return $s.Trim().ToLowerInvariant()
}

$devices = [WinAudioPolicy]::ListCaptureDevices()
$currentDefault = $devices | Where-Object { $_.IsDefault } | Select-Object -First 1

if ($Action -eq 'list') {
  @{
    ok = $true
    defaultDevice = $currentDefault
    devices = $devices
  } | ConvertTo-Json -Depth 4 -Compress
  exit 0
}

if ($Action -eq 'restore') {
  if (-not $DeviceId) {
    @{ ok = $false; error = 'DeviceId is required' } | ConvertTo-Json -Compress
    exit 1
  }
  $hr = [WinAudioPolicy]::SetDefaultCaptureDevice($DeviceId)
  @{
    ok = ($hr -eq 0)
    restoredId = $DeviceId
    hr = $hr
  } | ConvertTo-Json -Compress
  exit 0
}

if ($Action -eq 'set') {
  $targetNorm = Normalize-MicName $Label
  $matched = $null

  # 1순위: 정규화 이름 완전 일치
  foreach ($d in $devices) {
    if ((Normalize-MicName $d.Name) -eq $targetNorm) {
      $matched = $d
      break
    }
  }
  # 2순위: 부분 포함 일치
  if (-not $matched -and $targetNorm) {
    foreach ($d in $devices) {
      $dn = Normalize-MicName $d.Name
      if ($dn.Contains($targetNorm) -or $targetNorm.Contains($dn)) {
        $matched = $d
        break
      }
    }
  }

  if (-not $matched) {
    @{
      ok = $false
      error = "Matching Windows capture device not found"
      requestedLabel = $Label
      available = ($devices | ForEach-Object { $_.Name })
    } | ConvertTo-Json -Depth 3 -Compress
    exit 0
  }

  if ($currentDefault -and $currentDefault.Id -eq $matched.Id) {
    @{
      ok = $true
      switched = $false
      matchedId = $matched.Id
      matchedName = $matched.Name
      previousId = $currentDefault.Id
      previousName = $currentDefault.Name
    } | ConvertTo-Json -Compress
    exit 0
  }

  $hr = [WinAudioPolicy]::SetDefaultCaptureDevice($matched.Id)
  @{
    ok = ($hr -eq 0)
    switched = ($hr -eq 0)
    matchedId = $matched.Id
    matchedName = $matched.Name
    previousId = if ($currentDefault) { $currentDefault.Id } else { '' }
    previousName = if ($currentDefault) { $currentDefault.Name } else { '' }
    hr = $hr
  } | ConvertTo-Json -Compress
  exit 0
}
