# Windows desktop player

Double-click **Start Shimeji.cmd** in the project folder. The included x64 player starts Sword Kirby on the primary display’s work area. Drag a mascot, then release it while moving to throw it. Right-click a mascot or the notification-area icon to choose an action, manage mascots, toggle sound, switch characters, or exit.

To play edits from Shimeji Studio, export the character ZIP and use **Open character ZIP…** in the player menu. **Open character folder…** also accepts an extracted character or installation. You can drop a ZIP or folder onto the launcher in File Explorer, or pass its path on the command line.

Set Kirby down just above the top edge of a visible window to make him sit. Moving the window carries him along. Minimizing or closing it lets him fall. Release him while moving to play the pack's throw and landing animations.

The player uses the same JavaScript interpreter and XML files as the browser playground. A hidden WebView2 runs the engine. Windows draws the sprites as transparent topmost windows and routes clicks through their empty pixels. The player tracks visible application window edges on the primary display.

## Requirements

Windows x64, the .NET Desktop Runtime 8 or a later compatible Windows Desktop runtime, and the Microsoft Edge WebView2 Evergreen Runtime. The included executable uses the installed runtimes. Keep the project folders together so the player can load the engine, bundled characters, and default configuration. [Microsoft .NET Desktop Runtime](https://dotnet.microsoft.com/download/dotnet/8.0) · [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2)

## Build from source

With the .NET 8 SDK or later, run these commands from the project root. The build restores the Microsoft WebView2 SDK from NuGet.

~~~powershell
dotnet build desktop/ShimejiPlayer.csproj -c Release
dotnet publish desktop/ShimejiPlayer.csproj -c Release -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=None -p:PublishReferencesDocumentationFiles=false -o desktop/player
~~~

The publish step creates the executable and its WebView2 license and notices in desktop/player. The root launcher uses that executable first and can run the source project when the executable is absent.
