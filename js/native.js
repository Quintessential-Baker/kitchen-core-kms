// js/native.js — iPhone / iPad features, used only inside the Capacitor app.
//
// On the website (GitHub Pages) every function here does nothing or returns null, so the
// web app behaves exactly as before. Inside the app, Capacitor injects window.Capacitor
// and these helpers reach AirPrint, the camera barcode scanner and push notifications.

const cap = () => window.Capacitor;

export function isNativeApp() {
  try { return !!(cap() && cap().isNativePlatform && cap().isNativePlatform()); } catch (_) { return false; }
}

export function nativePlatform() {
  return isNativeApp() ? cap().getPlatform() : 'web';
}

const pluginCache = {};
function plugin(name) {
  if (!isNativeApp()) return null;
  if (!pluginCache[name]) {
    try { pluginCache[name] = cap().registerPlugin(name); } catch (_) { return null; }
  }
  return pluginCache[name];
}

// ---------------------------------------------------------------------------
// Printing (AirPrint)
// The app's web view ignores window.print(), so the app prints the page through the
// iOS print sheet instead. The page's @media print rules still apply, so only the
// #print-sheet content is printed, exactly as on the website.
// Returns true when the native print sheet handled it, false on the website.
// ---------------------------------------------------------------------------
export async function printPageNative(jobName = 'Kitchen Core') {
  const printer = plugin('Printer');
  if (!printer) return false;
  await printer.printWebView({ name: jobName });
  return true;
}

// ---------------------------------------------------------------------------
// Barcode / SKU scanning (native camera scanner; works offline)
// Returns the scanned text, '' if the user cancelled, or null when not in the app.
// ---------------------------------------------------------------------------
export async function scanBarcodeNative() {
  const scanner = plugin('CapacitorBarcodeScanner');
  if (!scanner) return null;
  try {
    const res = await scanner.scanBarcode({
      hint: 17,            // ALL barcode and QR formats
      scanInstructions: 'Point the camera at an item barcode or SKU label',
      scanButton: false,
      scanText: ' ',
      cameraDirection: 1,  // back camera
      scanOrientation: 3,  // follow device rotation
      cancelButtonAccessibilityLabel: 'Cancel scan',
    });
    return res && res.ScanResult ? String(res.ScanResult) : '';
  } catch (e) {
    const msg = String((e && (e.message || e.code)) || '');
    if (/cancel/i.test(msg)) return '';
    if (/permission|denied/i.test(msg)) throw new Error('Camera permission is off. Turn it on in Settings → Salvation Army KMS → Camera.');
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Push notifications
// The device token is saved in Supabase through core_register_push_device (see
// supabase/push_notifications.sql). The core-daily-alerts Edge Function sends the
// morning kitchen alerts to every registered device.
// ---------------------------------------------------------------------------
let pushListenersReady = false;
let lastToken = '';
let getClient = () => null;

async function savePushToken(token) {
  if (token) lastToken = token;
  const sb = getClient();
  if (!sb || !lastToken) return;
  try {
    const { data, error } = await sb.rpc('core_register_push_device', {
      p_token: lastToken,
      p_platform: nativePlatform(),
      p_device_name: (navigator.userAgent.match(/\((iPhone|iPad)[^;)]*/) || [])[1] || '',
    });
    if (error) console.warn('Push token save failed', error);
    else if (data && data.ok === false) console.warn('Push token save refused', data.error);
  } catch (e) { console.warn('Push token save failed', e); }
}

export async function initPushNotifications() {
  const push = plugin('PushNotifications');
  if (!push) return;
  try {
    if (!pushListenersReady) {
      pushListenersReady = true;
      await push.addListener('registration', (t) => savePushToken(t && t.value));
      await push.addListener('registrationError', (err) => console.warn('Push registration error', err));
      await push.addListener('pushNotificationActionPerformed', (action) => {
        const d = (action && action.notification && action.notification.data) || {};
        const tab = d.tab || (d.data && d.data.tab);
        if (['inventory', 'menu', 'eod', 'tags', 'temps'].includes(tab) && window.navigateTo) window.navigateTo(tab);
      });
    }
    let perm = await push.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await push.requestPermissions();
    if (perm.receive !== 'granted') return;
    await push.register();
  } catch (e) { console.warn('Push setup failed', e); }
}

// Call each time the app connects to Supabase, so the device token is saved there.
export function onCloudConnected() {
  if (!isNativeApp()) return;
  if (lastToken) savePushToken();
  else initPushNotifications();
}

// ---------------------------------------------------------------------------
// App start-up inside the native shell
// ---------------------------------------------------------------------------
export function initNativeShell({ supabaseClient, onResume } = {}) {
  if (!isNativeApp()) return;
  if (supabaseClient) getClient = supabaseClient;
  document.documentElement.classList.add('kms-native', 'kms-' + nativePlatform());

  // Coming back to the app from the background: pull the latest data.
  const app = plugin('App');
  if (app && onResume) {
    app.addListener('appStateChange', (s) => {
      if (s && s.isActive) { try { onResume(); } catch (_) {} }
    }).catch(() => {});
  }

  // Hide the splash screen as soon as the page is up, even if a later step fails.
  try { const splash = plugin('SplashScreen'); if (splash) splash.hide(); } catch (_) {}
}
