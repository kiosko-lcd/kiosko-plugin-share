/** The words the widgets paint, in the plugin's five languages (en, es, de, zh-Hans, zh-Hant). */
import { L } from './i18n.ts';

export const SCAN = L('Scan to open', 'Escanea para abrir', 'Zum Öffnen scannen', '扫码打开', '掃描開啟');
export const WIFI = L('Join the Wi-Fi', 'Conéctate a la Wi-Fi', 'Mit dem WLAN verbinden', '连接 Wi-Fi', '連線 Wi-Fi');
export const PASSWORD = L('Password: {p}', 'Contraseña: {p}', 'Passwort: {p}', '密码：{p}', '密碼：{p}');
export const OPEN_NETWORK = L('Open network, no password', 'Red abierta, sin contraseña', 'Offenes Netz, ohne Passwort', '开放网络，无需密码', '開放網路，不需密碼');
export const HIDDEN_NETWORK = L('hidden network', 'red oculta', 'verborgenes Netz', '隐藏网络', '隱藏網路');
export const PASSWORD_IN_CODE = L('The password is in the code', 'La contraseña va en el código', 'Das Passwort steckt im Code', '密码已包含在二维码中', '密碼已包含在 QR 碼中');
export const CALL = L('Call', 'Llamar', 'Anrufen', '拨打电话', '撥打電話');
export const MAIL = L('Write to', 'Escribir a', 'Schreiben an', '发邮件给', '寫信給');
export const PLACE = L('Place', 'Lugar', 'Ort', '地点', '地點');
export const NOTE = L('Note', 'Nota', 'Notiz', '便条', '便條');

export const BLOCKED_SCHEME = L('Not shown as a QR', 'No se muestra como QR', 'Nicht als QR-Code angezeigt', '不以二维码显示', '不以 QR 碼顯示');
export const BLOCKED_SCHEME_WHY = L(
  'Only web, Wi-Fi, phone, e-mail and map links become a QR',
  'Solo los enlaces web, de Wi-Fi, teléfono, correo y mapas se convierten en QR',
  'Nur Web-, WLAN-, Telefon-, E-Mail- und Kartenlinks werden zum QR-Code',
  '只有网页、Wi-Fi、电话、邮件和地图链接会转成二维码',
  '只有網頁、Wi-Fi、電話、郵件和地圖連結會轉成 QR 碼',
);
export const BLOCKED_DOMAIN = L('Domain not allowed', 'Dominio no permitido', 'Domain nicht erlaubt', '域名未获允许', '網域未獲允許');
export const BLOCKED_DOMAIN_WHY = L(
  'Not on this widget\'s list of allowed domains',
  'No está en la lista de dominios permitidos del widget',
  'Nicht in der Liste erlaubter Domains dieses Widgets',
  '不在此小组件的允许域名列表中',
  '不在此小工具的允許網域清單中',
);
export const BLOCKED_LONG = L('Too long for a QR', 'Demasiado largo para un QR', 'Zu lang für einen QR-Code', '太长，无法生成二维码', '太長，無法產生 QR 碼');
export const BLOCKED_LONG_WHY = L('Send a shorter link', 'Envía un enlace más corto', 'Sende einen kürzeren Link', '请发送较短的链接', '請傳送較短的連結');

export const NOTHING = L('Nothing shared', 'Nada compartido', 'Nichts geschickt', '暂无分享', '暫無分享');
export const NOT_SET_UP = L('Share to panel: not set up', 'Pásalo al panel: sin configurar', 'Ans Panel schicken: nicht eingerichtet', '发送到副屏：尚未设置', '傳到面板：尚未設定');
export const SET_UP_HOW = L(
  'Add the push name «{name}» in Settings → Push, or an ntfy topic in Data sources',
  'Crea el push «{name}» en Ajustes → Push, o un tema de ntfy en Fuentes de datos',
  'Lege den Push «{name}» unter Einstellungen → Push an, oder ein ntfy-Thema unter Datenquellen',
  '在“设置 → 推送”中添加推送名称“{name}”，或在“数据源”中添加 ntfy 主题',
  '在「設定 → 推送」中加入推送名稱「{name}」，或在「資料來源」中加入 ntfy 主題',
);
export const NTFY_REFUSED = L('{server} refused the token', '{server} rechazó el token', '{server} hat das Token abgelehnt', '{server} 拒绝了令牌', '{server} 拒絕了權杖');

export const JOIN_CALL = L('Join the call', 'Únete a la llamada', 'Dem Anruf beitreten', '加入通话', '加入通話');
export const STARTS_IN = L('in {d}', 'en {d}', 'in {d}', '{d}后开始', '{d}後開始');
export const STARTED_AGO = L('started {d} ago', 'empezó hace {d}', 'seit {d}', '{d}前开始', '{d}前開始');
export const NOW = L('now', 'ahora', 'jetzt', '现在', '現在');
export const PRIVATE = L('Private meeting', 'Reunión privada', 'Privater Termin', '私人会议', '私人會議');
export const NO_CALL = L('No call coming up', 'No hay llamadas a la vista', 'Kein Anruf in Sicht', '近期没有通话', '近期沒有通話');
