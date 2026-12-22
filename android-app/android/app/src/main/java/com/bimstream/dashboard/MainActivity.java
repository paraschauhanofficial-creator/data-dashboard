package com.bimstream.dashboard;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

/**
 * The BIMstream dashboard app. Capacitor shows the live dashboard; this
 * activity adds what keeps company data safe on a phone:
 *  - no screenshots or screen recording, and a blank card in Recent apps;
 *  - fingerprint / face / screen-lock check when the app opens, and again
 *    after it has been in the background for more than a minute;
 *  - home-screen shortcuts (Oversight, IVION, Search);
 *  - the back button goes back a page instead of closing the app.
 */
public class MainActivity extends BridgeActivity {

    static final String BASE = "https://data-dashboard-henna-chi.vercel.app";

    // Long enough to switch to the authenticator app for the 2FA code and back.
    private static final long RELOCK_AFTER_MS = 60_000;

    private static final int AUTHENTICATORS =
        BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;

    private FrameLayout lockView;
    private TextView lockText;
    private Button lockButton;
    private boolean unlocked = false;
    private boolean prompting = false;
    private boolean autoPrompt = true;
    private boolean noScreenLock = false;
    private long backgroundAt = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Before anything is drawn: the window can't be captured.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        registerPlugin(BimAppPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#0F1722"));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false);

        buildLockView();
        lock();

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = bridge != null ? bridge.getWebView() : null;
                if (web != null && web.canGoBack()) web.goBack();
                else moveTaskToBack(true);
            }
        });
    }

    // ---- Shortcuts ---------------------------------------------------------

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openShortcut(intent);
    }

    private void openShortcut(Intent intent) {
        if (intent == null || bridge == null) return;
        String key = intent.getStringExtra("bs_open");
        if (key == null) return;
        intent.removeExtra("bs_open");
        // Only these pages: nothing from outside can choose where the app goes.
        String path;
        switch (key) {
            case "oversight": path = "/todo"; break;
            case "ivion": path = "/ivion"; break;
            case "search": path = "/?search=1"; break;
            default: return;
        }
        WebView web = bridge.getWebView();
        web.post(() -> web.loadUrl(BASE + path));
    }

    // ---- Lock --------------------------------------------------------------

    @Override
    public void onStart() {
        super.onStart();
        if (unlocked && backgroundAt > 0 && SystemClock.elapsedRealtime() - backgroundAt > RELOCK_AFTER_MS) lock();
        else if (!unlocked && !prompting) autoPrompt = true; // came back to a locked app: ask again
        backgroundAt = 0;
    }

    @Override
    public void onResume() {
        super.onResume();
        if (!unlocked && autoPrompt && !prompting) authenticate();
    }

    @Override
    public void onStop() {
        super.onStop();
        if (!isChangingConfigurations()) backgroundAt = SystemClock.elapsedRealtime();
    }

    private void lock() {
        unlocked = false;
        autoPrompt = true;
        showLockMessage(getString(R.string.locked_text), getString(R.string.unlock_button), false);
        lockView.setVisibility(View.VISIBLE);
        lockView.bringToFront();
    }

    private void unlock() {
        unlocked = true;
        prompting = false;
        lockView.setVisibility(View.GONE);
    }

    private void authenticate() {
        int can = BiometricManager.from(this).canAuthenticate(AUTHENTICATORS);
        if (can != BiometricManager.BIOMETRIC_SUCCESS) {
            // No PIN, pattern, password or fingerprint on this phone: the app
            // stays locked, because anyone holding the phone could open it.
            showLockMessage(getString(R.string.no_lock_text), getString(R.string.no_lock_button), true);
            return;
        }
        prompting = true;
        BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
            .setTitle(getString(R.string.unlock_title))
            .setSubtitle(getString(R.string.unlock_subtitle))
            .setAllowedAuthenticators(AUTHENTICATORS)
            .build();
        new BiometricPrompt(this, ContextCompat.getMainExecutor(this), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                unlock();
            }

            @Override
            public void onAuthenticationError(int code, @NonNull CharSequence message) {
                // Cancelled or too many tries: wait for the Unlock button.
                prompting = false;
                autoPrompt = false;
            }
        }).authenticate(info);
    }

    private void showLockMessage(String text, String button, boolean openSettings) {
        noScreenLock = openSettings;
        lockText.setText(text);
        lockButton.setText(button);
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private void buildLockView() {
        lockView = new FrameLayout(this);
        lockView.setBackgroundColor(Color.parseColor("#0F1722"));
        lockView.setClickable(true); // nothing behind it can be touched
        lockView.setFocusable(true);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setPadding(dp(32), 0, dp(32), 0);

        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.ic_launcher_foreground);
        box.addView(icon, new LinearLayout.LayoutParams(dp(120), dp(120)));

        lockText = new TextView(this);
        lockText.setTextColor(Color.parseColor("#E6EDF3"));
        lockText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        lockText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tp.topMargin = dp(12);
        box.addView(lockText, tp);

        lockButton = new Button(this);
        lockButton.setAllCaps(false);
        lockButton.setTextColor(Color.WHITE);
        lockButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#2F7DF6"));
        bg.setCornerRadius(dp(10));
        lockButton.setBackground(bg);
        lockButton.setPadding(dp(28), dp(12), dp(28), dp(12));
        lockButton.setOnClickListener((v) -> {
            if (noScreenLock) startActivity(new Intent(Settings.ACTION_SECURITY_SETTINGS));
            else if (!prompting) authenticate();
        });
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bp.topMargin = dp(24);
        box.addView(lockButton, bp);

        FrameLayout.LayoutParams center = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        lockView.addView(box, center);

        ViewGroup root = findViewById(android.R.id.content);
        root.addView(lockView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }
}
