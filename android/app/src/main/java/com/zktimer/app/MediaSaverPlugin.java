package com.zktimer.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Saves a video file the app wrote into the phone's gallery (Movies/ZKT Timer).
 *
 * Inserts through MediaStore, which needs no permission from Android 10 on for files the
 * app adds itself. A library that also reads the gallery asks for READ_MEDIA_VIDEO and
 * READ_MEDIA_IMAGES, which Google Play only grants to apps whose core purpose is the
 * gallery. Android 7-9 would need WRITE_EXTERNAL_STORAGE, so there isAvailable reports
 * false and the web layer hands the file to the share sheet instead.
 */
@CapacitorPlugin(name = "MediaSaver")
public class MediaSaverPlugin extends Plugin {

    @PluginMethod()
    public void isAvailable(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q);
        call.resolve(result);
    }

    @PluginMethod()
    public void saveVideo(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("unsupported", "unsupported");
            return;
        }
        String path = call.getString("path");
        String name = call.getString("name");
        if (path == null || name == null) {
            call.reject("path and name are required");
            return;
        }
        String filePath = path.startsWith("file://") ? Uri.parse(path).getPath() : path;
        File source = new File(filePath);
        if (!source.isFile()) {
            call.reject("file not found");
            return;
        }

        // Copying a video takes a moment, so it runs on its own thread.
        new Thread(() -> {
            ContentResolver resolver = getContext().getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Video.Media.DISPLAY_NAME, name);
            values.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
            values.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/ZKT Timer");
            values.put(MediaStore.Video.Media.IS_PENDING, 1);

            Uri item = null;
            try {
                item = resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values);
                if (item == null) throw new IllegalStateException("insert returned null");
                try (InputStream in = new FileInputStream(source); OutputStream out = resolver.openOutputStream(item)) {
                    if (out == null) throw new IllegalStateException("no output stream");
                    byte[] buffer = new byte[64 * 1024];
                    int read;
                    while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
                }
                values.clear();
                values.put(MediaStore.Video.Media.IS_PENDING, 0);
                resolver.update(item, values, null, null);
                JSObject result = new JSObject();
                result.put("saved", true);
                call.resolve(result);
            } catch (Exception e) {
                if (item != null) resolver.delete(item, null, null);
                call.reject("save failed", e);
            }
        }).start();
    }
}
