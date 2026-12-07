==== Shimeji Studio ====

Open index.html in a current browser to build and play a character offline.
Choose Sword Kirby or Kirby from the character pack menu, start a New
character with one PNG, or use Open pack to select a ZIP, an existing
character folder or an entire Shimeji installation.
Selecting the whole installation lets the editor find shared configuration.

In Action editor, select an action and click Play to preview its sprite
sequence. Select a frame to change its sprite, duration, anchor, velocity
or sound. Drag frames into order, or use the move buttons below the timeline.
One tick in the bundled engine is 40 ms. Use the Action tab in the inspector
to edit action parameters, conditional animations and sequence steps.

Use the plus beside Actions to build an animation from a series of sprites,
define movement or a jump, chain existing actions, or select between
actions using conditions. Enable "Create a matching behavior" if the
character should perform it on its own.
Behaviors lets you edit frequency weights, conditions and next behaviors.
The engine chooses among eligible behaviors using their relative weights.
Live preview plays the selected frame sequence in place. Playtest runs the
selected action in the new engine. In Playground, watch automatic behaviors,
trigger an action or behavior, add mascots, drag and throw them, or pause
and advance one tick at a time. Edit this action returns to its definition.
Enable Show test window to try window landings. Drag its title bar or
focus it and use the arrow keys to move a perched mascot.

==== Windows desktop player ====

Double-click Start Shimeji.cmd for a transparent mascot that walks across
the primary Windows work area. The player uses the Studio engine, .NET 8
Desktop Runtime (x64) and Microsoft Edge WebView2. Right-click the mascot
or its tray icon to run an action, add or remove a mascot, toggle sound,
open a character ZIP/folder, or exit.
You can also drop an exported ZIP on Start Shimeji.cmd.
Set Kirby down gently above a visible window's top edge to sit him there.
He rides along when you move the window and falls if you close or minimize it.

The new engine implements timing, movement, action sequences, conditional
selection, weighted transitions, dragging, throwing, and breeding. It
interprets arithmetic, comparisons, boolean conditions, Math helpers and
mascot environment properties from XML. Legacy Java extensions, unrestricted
JavaScript and actions that move or throw application windows require a compatible
Shimeji-ee runtime. Their XML remains available when exporting a pack.

The editor saves drafts in this browser. Use the character pack menu to
resume a draft. Export pack downloads a ZIP with the character's sprites,
sounds and edited configuration. Open the ZIP directly in the Windows
player. To use it with the legacy runtime, extract it into a copy of your
Shimeji installation and start Shimeji-ee.jar there. To edit the export
again, choose Open pack and open its ZIP.

Studio and its new desktop player require no Java installation. The JAR supplied
here uses a JavaScript engine for scripted behaviors and was tested with
Java 8. Stock Java 21 lacks that engine.

For maintenance, run node editor/build-bundle.mjs after changing the
characters shipped under img/ or their configuration under conf/.
Run node --test tests/*.test.mjs for the engine and expression checks.
Windows build instructions are in desktop/README.md.

==== Original desktop application readme ====

** Kilkakon note: This is a tweaked version of the original readme, but is largely the same as the normal one.

shimeji-ee

Shimeji English Enhanced

Shimeji-ee is a Windows desktop mascot that freely wanders and plays around the screen.  The mascot is very configurable; its actions are defined through xml and its animations/images can be (painstakingly) customized.  Shimeji was originally created by Yuki Yamada of Group Finity (http://www.group-finity.com/Shimeji/).  This branch of the original Shimeji project not only translates the program/source to English, but adds additional enhancements to Shimeji.

==== Contents ==== 

1. Homepage
2. Requirements
3. How to Start
4. Basic Configuration
5. Advanced Configuration
6. How to Quit
7. How to Uninstall
8. Source
9. Library
10. Trouble Shooting

==== Homepage ==== 

Homepage: http://kilkakon.com/shimeji

Original homepage (rip): https://code.google.com/p/shimeji-ee/

==== Requirements ==== 

1. Windows XP or higher
2. Java

==== How to Start ==== 

Double Click the Shimeji-ee file (Shimeji-ee.jar).

Right click the tray icon for general options.

Right click a Shimeji for options relating to it.

For a tutorial on how to get Shimeji running, watch this video: https://www.youtube.com/watch?v=S7fPCGh5xxo

You can also join my Discord group: https://discord.gg/dcJGAn3

==== Basic Configuration ==== 

If you want multiple Shimeji types, you must have multiple image sets.  Basically, you put different folders with the correct Shimeji images under the img directory.

For example, if you want to add, say, a new Batman Shimeji:

1. Create an img/Batman folder.
2. You must have an image set that mimicks the contents of img/Shimeji.  Create and put new versions of shime1.png - shime46.png (with Batman images of course) in the img/Batman folder.  The filenames must be the same as the img/Shimeji files.  Refer to img/Shimeji for the proper character positions.
3. Start Shimeji-ee.  Now Shimeji and Batman will drop.  Right click Batman to perform Batman specific options.  Adding "Call Shimeji" from the tray icon will randomly create add either Shimeji or Batman.

When Shimeji-ee starts, one Shimeji for every image set in the img folder will be created.  If you have too many image sets, a lot of your computer's memory will be used... so be careful.  Shimeji-ee can eat up to 60% of your system's free memory.  

Shimeji-ee will ignore all the image sets that are in the img/unused folder, so you can hide image sets in there.  There is also a tool, Image Set Chooser, that will let you select image sets at run time.  It remembers previous options via the conf/settings.properties file.  Don't choose too many at once.

For more information, read through the configuration files in conf/.  Most options are somewhat complicated, but it's not too hard to limit the total number of Shimeji or to turn off certain behaviors (hint: set frequency to 0.)

==== Advanced Configuration ==== 

All configuration files are located in the in the conf folders.  In general, none of these should need to be touched.

The logging.properties file defines how logging errors is done.
The actions.xml file specifies the different actions Shimeji can do.  When listing images, only include the file name.  More detail on this file will hopefully be added later.
The behaviors.xml file specifies when Shimeji performs each action.  More detail on this file will /hopefully be added later.
The settings.properties file details which Shimeji are active as well as the windows with which they can interact. These settings can be changed using the program itself.

Each type of Shimeji is configured through:

1. An image set.  This is located in img/[NAME].  The image set must contain all image files specified in the actions file. 
2. An actions file.  Unless img/[NAME]/conf/actions.xml or conf/[NAME]/actions.xml exists, conf/actions.xml will be used.
3. A behaviors file.  Unless img/[NAME]/conf/behaviors.xml or conf/[NAME]/behaviors.xml exists, conf/behaviors.xml will be used.

When Shimeji-ee starts, one Shimeji for every image set in the img folder will be created.  If you have too many image sets, a lot of your computer's memory will be used... so be careful.  Shimeji-ee can eat up to 60% of your system's free memory.  

Shimeji-ee will ignore all the image sets that are in the img/unused folder, so you can hide image sets in there.  There is also a tool, Image Set Chooser, that will let you select image sets at run time.  It remembers previous options via the ActiveShimeji file.  Don't choose too many at once.

The Image Set Chooser looks for the shime1.png image.  If it's not found, no image set preview will be shown.  Even if you're not using an image named shime1.png in your image set, you should include one for the Image Set Chooser's sake.

Editing an existing configuration is fairly straightforward.  But writing a brand new configuration file is very time consuming and requires a lot of trial and error.  Hopefully someone will write a guide for it someday, but until then, you'll have to look at the existing conf files to figure it out.  Basically, for every Behavior, there must be a corresponding action.  Actions and Behaviors can be a sequence of other actions or behaviors.

The following actions must be present for the actions.xml to be valid:

ChaseMouse
Fall
Dragged
Thrown

The following behaviors must be present for the behaviors.xml to be valid:

ChaseMouse
Fall
Dragged
Thrown

The icon used for the system tray is img/icon.png

==== How to Quit ==== 

Right-click the tray icon of Shimeji, Select "Dismiss All"

==== How to Uninstall ==== 

Delete the unzipped folder.

==== Source ====

Programmers may feel free to use the source.  The Shimeji-ee source is under the New BSD license.
Follow the zlib/libpng licenses.

==== Library ====

lib / jna.jar and lib / examples.jar of the JNA library.
JNA follows the LGPL.
lib / AbsoluteLayout.jar from Netbeans.

==== Trouble Shooting ====

For a tutorial on how to get Shimeji running, watch this video: https://www.youtube.com/watch?v=S7fPCGh5xxo

You can also join my Discord group: https://discord.gg/dcJGAn3

Shimeji-ee takes a LOT of time to start if you have a lot of image sets, so give it some time.  Try moving all but one image set from the img folder to the img/unused folder to see if you have a memory problem.  If Shimeji is running out of memory, try editing Shimeji-ee.bat and change "-Xmx1000m" to a higher number.

If the Shimeji-ee icon appears, but no Shimeji appear:

1. Make sure you have the newest version of Shimeji-ee.
2. Make sure you only have image set folders in your img directory.
3. Make sure you have Java on your system.
4. If you're somewhat computer savvy, you can try running Shimeji-ee from the command line.  Navigate to the Shimeji-ee directory and run this command: "C:\Program Files (x86)\Java\jre6\bin\java" -jar Shimeji-ee.jar
5. Try checking the log (ShimejiLogX.log) for errors.  If you find a bug (which is very likely), post it up on the Shimeji-ee homepage in the issues section.
