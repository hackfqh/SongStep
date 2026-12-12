"""Stop inference if the native host exits, including forced termination."""
import os,threading,time

def watch_parent(parent):
 if os.name=='nt':
  # Windows keeps the original getppid after termination. Hold a process handle,
  # then wait on it instead of trusting a numeric PID that might be reused.
  import ctypes
  from ctypes import wintypes
  kernel=ctypes.WinDLL('kernel32',use_last_error=True)
  kernel.OpenProcess.argtypes=[wintypes.DWORD,wintypes.BOOL,wintypes.DWORD];kernel.OpenProcess.restype=wintypes.HANDLE
  kernel.WaitForSingleObject.argtypes=[wintypes.HANDLE,wintypes.DWORD];kernel.WaitForSingleObject.restype=wintypes.DWORD
  kernel.CloseHandle.argtypes=[wintypes.HANDLE];kernel.CloseHandle.restype=wintypes.BOOL
  handle=kernel.OpenProcess(0x00100000,False,parent) # SYNCHRONIZE only
  if not handle:os._exit(130)
  def monitor():
   try:kernel.WaitForSingleObject(handle,0xFFFFFFFF)
   finally:kernel.CloseHandle(handle)
   os._exit(130)
 else:
  def monitor():
   while os.getppid()==parent:time.sleep(.5)
   os._exit(130)
 threading.Thread(target=monitor,daemon=True).start()
