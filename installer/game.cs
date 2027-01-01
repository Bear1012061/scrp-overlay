/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
// Windows 10 2004+. A local pipe to the overlay. No desktop capture, network or files.
// Each request returns one 32-bit length followed by that many bytes.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Text;
using System.Threading;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;

class Game : IDisposable {
    [DllImport("user32")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] static extern int GetWindowThreadProcessId(IntPtr w, out int pid);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr w);
    [DllImport("user32")] static extern bool IsIconic(IntPtr w);
    [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr w, int attr, out Rect r, int size);
    struct Rect { public int left, top, right, bottom; }
    static int Owner(IntPtr w) { int id; GetWindowThreadProcessId(w, out id); return id; }
    static int parent;
    static IntPtr window;
    static int pid;
    static Rect bounds;
    [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr w);
    [DllImport("user32")] static extern uint MapVirtualKey(uint code, uint kind);
    [DllImport("user32")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    static bool Eligible(IntPtr w) {
        return w != IntPtr.Zero && IsWindowVisible(w) && !IsIconic(w);
    }
    static bool SelectGame() {
        var active = GetForegroundWindow();
        int fg = Owner(active);
        if (fg != parent && fg != pid) {
            try { using(var p=Process.GetProcessById(fg)) if(p.ProcessName!="RobloxPlayerBeta") { window=IntPtr.Zero; pid=0; return false; } }
            catch(ArgumentException) { return false; }
            window = IntPtr.Zero;
            pid = 0;
        }
        if (!Eligible(window) || Owner(window) != pid) {
            window = IntPtr.Zero;
            pid = 0;
            foreach (string name in new [] {"RobloxPlayerBeta"}) {
                foreach (var p in Process.GetProcessesByName(name)) using (p) {
                    try {
                        var candidate = p.MainWindowHandle;
                        if ((fg == parent || p.Id == fg) && Eligible(candidate) && Owner(candidate) == p.Id) {
                            window = candidate;
                            pid = p.Id;
                            break;
                        }
                    } catch (InvalidOperationException) {}
                }
                if (window != IntPtr.Zero) break;
            }
        }
        return Eligible(window) && (pid == fg || parent == fg) &&
            DwmGetWindowAttribute(window, 9, out bounds, 16) == 0 && bounds.right > bounds.left && bounds.bottom > bounds.top;
    }

    // Query the active output's SDR white in units of 80 nits. Match the
    // monitor's GDI name, since a second monitor can have different settings.
    [DllImport("user32")] static extern IntPtr MonitorFromWindow(IntPtr w, int flags);
    [DllImport("user32", CharSet=CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr m, IntPtr info);
    [DllImport("user32")] static extern int GetDisplayConfigBufferSizes(int flags, out int paths, out int modes);
    [DllImport("user32")] static extern int QueryDisplayConfig(int flags, ref int paths, byte[] path, ref int modes, byte[] mode, IntPtr topology);
    [DllImport("user32")] static extern int DisplayConfigGetDeviceInfo(IntPtr info);
    static int WhiteLevel() {
        int n, m;
        if (GetDisplayConfigBufferSizes(2, out n, out m) != 0 || n < 1 || n > 128 || m < 1 || m > 512) return 0;
        // DISPLAYCONFIG_PATH_INFO and DISPLAYCONFIG_MODE_INFO, QDC_ONLY_ACTIVE_PATHS.
        byte[] paths = new byte[n*72];
        if (QueryDisplayConfig(2, ref n, paths, ref m, new byte[m*64], IntPtr.Zero) != 0) return 0;
        var buffer = Marshal.AllocHGlobal(104);
        try {
            Marshal.WriteInt32(buffer,104);
            if (!GetMonitorInfo(MonitorFromWindow(window,2),buffer)) return 0;
            string monitor = Marshal.PtrToStringUni(IntPtr.Add(buffer,40));
            for (int i=0;i<n;i++) {
                Marshal.WriteInt32(buffer,1);
                Marshal.WriteInt32(buffer,4,84);
                Marshal.Copy(paths,i*72,IntPtr.Add(buffer,8),12);
                if (DisplayConfigGetDeviceInfo(buffer)!=0 || monitor!=Marshal.PtrToStringUni(IntPtr.Add(buffer,20))) continue;
                Marshal.Copy(paths,i*72+20,IntPtr.Add(buffer,8),12);
                Marshal.WriteInt32(buffer,8);
                Marshal.WriteInt32(buffer,4,32);
                if (DisplayConfigGetDeviceInfo(buffer)!=0 || (Marshal.ReadInt32(buffer,20)&2)==0) return 0;
                Marshal.WriteInt32(buffer,11);
                Marshal.WriteInt32(buffer,4,24);
                if (DisplayConfigGetDeviceInfo(buffer)==0) return Marshal.ReadInt32(buffer,20);
            }
            return 0;
        } finally { Marshal.FreeHGlobal(buffer); }
    }

    [ComImport, Guid("3628e81b-3cac-4c60-b7f4-23ce0e0c3356"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface CaptureInterop { IntPtr CreateForWindow(IntPtr hwnd, ref Guid iid); }
    [ComImport, Guid("a9b3d012-3df2-4ee3-b8d1-8695f457d3c1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface SurfaceAccess { IntPtr GetInterface(ref Guid iid); }
    [DllImport("d3d11")] static extern int D3D11CreateDevice(IntPtr adapter, int driver, IntPtr software, int flags,
        IntPtr levels, int count, int sdk, out IntPtr device, out int level, out IntPtr context);
    [DllImport("d3d11")] static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgi, out IntPtr result);
    struct Texture { public int width,height,mips,array,format,samples,quality,usage,bind,cpu,misc; }
    struct Mapped { public IntPtr data; public int pitch, depth; }
    struct Box { public int left,top,front,right,bottom,back; }
    delegate int CreateTexture(IntPtr dev, ref Texture desc, IntPtr init, out IntPtr texture);
    delegate int Map(IntPtr ctx, IntPtr texture, int sub, int mode, int flags, out Mapped result);
    delegate void Unmap(IntPtr ctx, IntPtr texture, int sub);
    delegate void CopyRegion(IntPtr ctx, IntPtr dest, int sub, int x, int y, int z, IntPtr src, int srcSub, ref Box box);
    // ID3D11Device::CreateTexture2D and ID3D11DeviceContext::{Map, Unmap, CopySubresourceRegion}.
    static T Method<T>(IntPtr obj, int slot) where T:class {
        return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj), slot*IntPtr.Size),typeof(T));
    }
    static void Check(int hr) { Marshal.ThrowExceptionForHR(hr); }
    IntPtr device, context, staging;
    IDirect3DDevice winDevice;
    Direct3D11CaptureFramePool pool;
    GraphicsCaptureSession session;
    GraphicsCaptureItem item;
    Direct3D11CaptureFrame last;
    IntPtr source;
    int width, height, capacityW, capacityH;
    int white, checkedAt;
    readonly BinaryWriter output = new BinaryWriter(Console.OpenStandardOutput());
    void Start() {
        if (session!=null && source==window && bounds.right-bounds.left==width && bounds.bottom-bounds.top==height) return;
        Dispose();
        source=window;
        int level;
        Check(D3D11CreateDevice(IntPtr.Zero,1,IntPtr.Zero,32,IntPtr.Zero,0,7,out device,out level,out context));
        var dxgiId = new Guid("54ec77fa-1377-44e6-8c32-88fd5f44c84c");
        IntPtr dxgi, result;
        Check(Marshal.QueryInterface(device,ref dxgiId,out dxgi));
        try { Check(CreateDirect3D11DeviceFromDXGIDevice(dxgi,out result)); }
        finally { Marshal.Release(dxgi); }
        try { winDevice=(IDirect3DDevice)Marshal.GetObjectForIUnknown(result); }
        finally { Marshal.Release(result); }
        var factory=(CaptureInterop)WindowsRuntimeMarshal.GetActivationFactory(typeof(GraphicsCaptureItem));
        var guid=new Guid("79c3f95b-31f7-4ec2-a464-632ef5d30760");
        var ptr=factory.CreateForWindow(window,ref guid);
        try { item=(GraphicsCaptureItem)Marshal.GetObjectForIUnknown(ptr); }
        finally { Marshal.Release(ptr); }
        width=item.Size.Width; height=item.Size.Height;
        pool=Direct3D11CaptureFramePool.CreateFreeThreaded(winDevice,DirectXPixelFormat.R16G16B16A16Float,3,item.Size);
        session=pool.CreateCaptureSession(item);
        session.IsCursorCaptureEnabled=false;
        session.StartCapture();
        white=WhiteLevel(); checkedAt=Environment.TickCount;
    }
    public void Dispose() {
        if (last!=null) { last.Dispose(); last=null; }
        if (session!=null) { session.Dispose(); session=null; }
        if (pool!=null) { pool.Dispose(); pool=null; }
        item=null;
        if (winDevice!=null) { winDevice.Dispose(); winDevice=null; }
        foreach (var p in new []{staging,context,device}) if (p!=IntPtr.Zero) Marshal.Release(p);
        staging=context=device=IntPtr.Zero;
        capacityW=capacityH=0;
    }
    // Half-float linear scRGB to sRGB for matching. The fourth byte carries
    // relative luminance (50 = SDR white) for neutral phone samples only.
    readonly byte[] srgb = new byte[65536], light = new byte[65536];
    int converted = -1;
    void ConvertTable() {
        if (white==converted) return;
        double scale = Math.Max(1,white/1000.0);
        for(int i=0;i<31744;i++) {
            int exponent=i>>10;
            double v=(exponent==0 ? i/16777216.0 : (1+(i&1023)/1024.0)*Math.Pow(2,exponent-15))/scale;
            srgb[i]=(byte)Math.Round(255*Math.Min(1,v<=0.0031308 ? v*12.92 : 1.055*Math.Pow(v,1/2.4)-0.055));
            light[i]=white>0 ? (byte)Math.Min(255,Math.Round(v*50)) : (byte)0;
        }
        converted=white;
    }
    void Copy(IntPtr src, int x,int y,int w,int h, BinaryWriter dest) {
        int left=Math.Max(0,x), top=Math.Max(0,y);
        int right=Math.Min(width,x+w), bottom=Math.Min(height,y+h);
        byte[] pixels=new byte[w*h*4];
        if (right>left && bottom>top) {
            if (w>capacityW || h>capacityH) {
                if (staging!=IntPtr.Zero) Marshal.Release(staging);
                staging=IntPtr.Zero;
                var desc=new Texture {width=Math.Max(w,capacityW),height=Math.Max(h,capacityH),mips=1,array=1,
                    format=10,samples=1,usage=3,cpu=0x20000};
                Check(Method<CreateTexture>(device,5)(device,ref desc,IntPtr.Zero,out staging));
                capacityW=desc.width; capacityH=desc.height;
            }
            var box=new Box {left=left,top=top,right=right,bottom=bottom,back=1};
            Method<CopyRegion>(context,46)(context,staging,0,0,0,0,src,0,ref box);
            Mapped map;
            Check(Method<Map>(context,14)(context,staging,0,1,0,out map));
            try {
                var row=new short[(right-left)*4];
                for(int j=top;j<bottom;j++) {
                    Marshal.Copy(IntPtr.Add(map.data,(j-top)*map.pitch),row,0,row.Length);
                    int k=((j-y)*w+left-x)*4;
                    for(int i=0;i<row.Length;i+=4) {
                        int r=(ushort)row[i], g=(ushort)row[i+1], b=(ushort)row[i+2];
                        pixels[k++]=srgb[b]; pixels[k++]=srgb[g]; pixels[k++]=srgb[r];
                        pixels[k++]=light[g];
                    }
                }
            } finally { Method<Unmap>(context,15)(context,staging,0); }
        }
        dest.Write(pixels);
    }
    void Read(string line) {
        if (!SelectGame() || line=="stop") { Dispose(); output.Write(0); return; }
        if (line=="focus") { Dispose(); output.Write(1); output.Write((byte)1); return; }
        if (line.Length==5 && line.StartsWith("key ") && line[4]>='0' && line[4]<='9') {
            // Only an explicit tool digit, only to the selected Roblox Player.
            SetForegroundWindow(window);
            bool focused=GetForegroundWindow()==window;
            if (focused) {
                byte key=(byte)line[4], scan=(byte)MapVirtualKey((uint)line[4],0);
                keybd_event(key,scan,0,UIntPtr.Zero);
                Thread.Sleep(25);
                keybd_event(key,scan,2,UIntPtr.Zero);
            }
            output.Write(1); output.Write((byte)(focused ? 1 : 0)); return;
        }
        Start();
        if (unchecked((uint)(Environment.TickCount-checkedAt))>2000) { white=WhiteLevel(); checkedAt=Environment.TickCount; }
        ConvertTable();
        for(int i=0;i<40;i++) {
            var next=pool.TryGetNextFrame();
            if (next==null) {
                if(last!=null) break;
                Thread.Sleep(10);
            } else {
                if(last!=null) last.Dispose();
                last=next;
            }
        }
        if (last==null || last.ContentSize.Width!=width || last.ContentSize.Height!=height) {
            Dispose(); output.Write(0); return;
        }
        var id=new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c");
        var texture=((SurfaceAccess)last.Surface).GetInterface(ref id);
        try {
            using(var buf=new MemoryStream()) using(var writer=new BinaryWriter(buf)) {
                var parts=line.Split(' ');
                for(int i=0;i<parts.Length;i+=4) {
                    int x=int.Parse(parts[i]), y=int.Parse(parts[i+1]), w=int.Parse(parts[i+2]), h=int.Parse(parts[i+3]);
                    if(w<1 || h<1 || w>16384 || h>16384 || buf.Length+4L*w*h>200000000) throw new ArgumentException();
                    Copy(texture,x-bounds.left,y-bounds.top,w,h,writer);
                }
                if (!SelectGame() || source!=window) { Dispose(); output.Write(0); return; }
                output.Write((int)buf.Length);
                output.Write(buf.GetBuffer(),0,(int)buf.Length);
            }
        } finally { Marshal.Release(texture); }
    }
    static void Main(string[] args) {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        parent=int.Parse(args[0]);
        using(var game=new Game()) {
            string line;
            while ((line=Console.ReadLine())!=null) {
                try { game.Read(line); }
                catch(Exception ex) { Console.Error.WriteLine(ex.ToString()); game.Dispose(); game.output.Write(-1); }
                game.output.Flush();
            }
        }
    }
}
