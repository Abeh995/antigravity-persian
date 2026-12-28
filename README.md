# Antigravity Persian & RTL (پشتیبانی فارسی، راست‌به‌چپ و Markdown Live Preview)

افزونه **Antigravity Persian & RTL** برای بهبود تجربه کار با زبان فارسی، راست‌به‌چپ (RTL)، فونت وزیرمتن (Vazirmatn) و خواندن/ویرایش حرفه‌ای فایل‌های Markdown در **Antigravity IDE** و **VS Code** طراحی شده است.

---

## ✨ ویژگی‌های کلیدی

### ۱. Markdown Viewer & Live Preview (سبک Obsidian)
- باز شدن خودکار فایل‌های `.md` در یک نمایشگر تمیز و مدرن با فونت **وزیرمتن** و هماهنگ با تم تیره/روشن IDE.
- **ویرایش بلوکی (Block Live Preview):** با کلیک روی هر پاراگراف، تیتر یا لیست، همان بلوک به حالت ویرایش متن تبدیل می‌شود و با `Esc`، `Ctrl+Enter` یا کلیک بیرون، ذخیره و رندر می‌گردد.
- **تشخیص هوشمند RTL/LTR:** جهت هر بلوک به صورت مجزا تشخیص داده می‌شود و بلاک‌های کد همیشه `LTR` باقی می‌مانند.
- **امکانات کامل و ۱۰۰٪ آفلاین:**
  - جداول (Tables) و چک‌لیست‌های تعاملی (`- [ ]` / `- [x]`)
  - Calloutهای سبک Obsidian/GitHub (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`)
  - رنگی‌سازی کد (`highlight.js`) با دکمه کپی
  - فرمول‌های ریاضی (`KaTeX`) و نمودارهای (`Mermaid`)
  - فهرست مطالب (Table of Contents) شناور و بازشونده
  - دکمه سوییچ فوری بین **Markdown Viewer** و **ویرایش سورس (Source)** در نوار بالای تب

### ۲. رفع تداخل Minimap و RTL در ادیتور متنی
- در حالت سورس ادیتور (`.md` و `.txt`)، خطوط فارسی به صورت خودکار راست‌چین می‌شوند و فاصله ایمن (`padding-right`) متناسب با عرض Minimap و اسکرول‌بار عمودی اعمال می‌شود تا متن زیر Minimap نرود.

### ۳. RTL هوشمند چت، محیط IDE و فونت وزیرمتن
- تشخیص آنی متن فارسی در پیام‌های استریم‌شده چت و کادر ورودی (Input) در **Antigravity IDE**.
- اعمال فونت متغیر `Vazirmatn.woff2` (وزن‌های ۱۰۰ تا ۹۰۰) به صورت آفلاین روی کاراکترهای فارسی بدون تغییر فونت کدهای انگلیسی.
- اعلان دسکتاپ لینوکس (`notify-send`) هنگام پایان کار ایجنت (قابل فعال/غیرفعال‌سازی).

---

## 📦 نصب (Installation)

### روش ۱: نصب از فایل VSIX (از بخش Releases)
1. آخرین فایل `.vsix` را از صفحه [Releases](https://github.com/Abeh995/antigravity-persian/releases) دانلود کنید.
2. در Antigravity IDE یا VS Code کلید `Ctrl+Shift+P` را بزنید و گزینه `Extensions: Install from VSIX...` را انتخاب کنید.

### روش ۲: بیلد از سورس
```bash
git clone https://github.com/Abeh995/antigravity-persian.git
cd antigravity-persian
npm install
npm run package
```

> **نکته برای بخش چت و محیط IDE:** قابلیت **Markdown Viewer** به صورت بومی و بدون هیچ پیش‌نیازی کار می‌کند. برای اعمال RTL روی پنل چت و محیط Antigravity IDE، باید IDE با فلگ `--remote-debugging-port=9222` اجرا شده باشد (در `antigravity-ide-flags.conf` یا میانبر اجرا).

---

## 🛠 دستورات (Command Palette)

- `نمایش با Persian Markdown Viewer` / `ویرایش سورس Markdown`
- `فارسی: فعال/غیرفعال کردن RTL و استایل‌ها`
- `فارسی: اعمال مجدد استایل‌ها و فونت`
- `فارسی: فعال/غیرفعال کردن اسکرول افقی چت‌ها`
- `فارسی: فعال/غیرفعال کردن اعلان‌های دسکتاپ ایجنت`
- `فارسی: راه‌اندازی مجدد سرویس`

---

## 📄 لایسنس
منتشر شده تحت لایسنس [MIT](LICENSE).
