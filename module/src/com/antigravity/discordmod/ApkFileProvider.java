package com.antigravity.discordmod;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Lightweight, zero-dependency FileProvider strictly scoped to <cacheDir>/updates/*.apk
 * for handing downloaded GitHub Release APKs to Android PackageInstaller.
 */
public class ApkFileProvider extends ContentProvider {
    public static final String AUTHORITY = "com.antigravity.discordmod.fileprovider";

    public static Uri getUriForApk(Context ctx, File apkFile) {
        return new Uri.Builder()
            .scheme("content")
            .authority(AUTHORITY)
            .appendPath("updates")
            .appendPath(apkFile.getName())
            .build();
    }

    private File resolveApkFile(Uri uri) throws FileNotFoundException {
        Context ctx = getContext();
        if (ctx == null || uri == null) {
            throw new FileNotFoundException("Invalid context or uri");
        }
        String name = uri.getLastPathSegment();
        if (name == null || name.isEmpty() || name.contains("/") || name.contains("\\") || name.contains("..")) {
            throw new FileNotFoundException("Invalid filename");
        }
        if (!name.toLowerCase().endsWith(".apk")) {
            throw new FileNotFoundException("Only APK files are allowed");
        }
        File dir = new File(ctx.getCacheDir(), "updates");
        File file = new File(dir, name);
        if (!file.exists() || !file.isFile()) {
            throw new FileNotFoundException("APK file not found: " + name);
        }
        return file;
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = resolveApkFile(uri);
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        try {
            File file = resolveApkFile(uri);
            String[] cols = (projection != null && projection.length > 0)
                ? projection
                : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
            MatrixCursor cursor = new MatrixCursor(cols, 1);
            Object[] values = new Object[cols.length];
            for (int i = 0; i < cols.length; i++) {
                if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) {
                    values[i] = file.getName();
                } else if (OpenableColumns.SIZE.equals(cols[i])) {
                    values[i] = file.length();
                } else {
                    values[i] = null;
                }
            }
            cursor.addRow(values);
            return cursor;
        } catch (FileNotFoundException e) {
            return new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, 0);
        }
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
