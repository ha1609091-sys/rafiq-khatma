# دليل تفعيل الحسابات والمزامنة الأونلاين (Firebase) — رفيق الختمة

البرنامج يعمل فوراً في **وضع التجربة المحلي** (فيه حسابين جاهزين: `@ahmed` و `@mohamed` وحساب `@youssef` باعتلك طلب صداقة عشان تجرب التحدي وإضافة الأصدقاء فوراً!).

ولكي يعمل **تسجيل الدخول بالإيميل + إضافة الأصدقاء باليوزرنيم + ختمات القراءة** بين موبايلات مختلفة في أي مكان في العالم، اتبع الخطوات دي مرة واحدة (مجانية بالكامل):

---

## ١. إنشاء مشروع Firebase

1. افتح https://console.firebase.google.com وسجّل دخول بجوجل.
2. اضغط **Create a project** وسمّيه `rafiq-khatma` (مش لازم Google Analytics).

## ٢. تفعيل تسجيل الدخول بالإيميل (Authentication)

1. من القائمة الجانبية ادخل على **Build ← Authentication ← Get started**.
2. من تبويب **Sign-in method** فعّل **Email/Password** ثم اضغط **Save**.

## ٣. إنشاء قاعدة البيانات (Realtime Database)

1. من القائمة الجانبية ادخل على **Build ← Realtime Database ← Create Database**.
2. اختار المنطقة (مثلاً `europe-west1`) ← **Start in test mode** ← **Enable**.
3. ادخل على تبويب **Rules** وضع القواعد التالية واضغط **Publish**:

```json
{
  "rules": {
    "users": {
      ".read": "auth != null",
      "$uid": {
        ".write": "auth != null && auth.uid == $uid"
      }
    },
    "usernames": {
      ".read": true,
      "$username": {
        ".write": "auth != null && (!data.exists() || data.val() == auth.uid)"
      }
    },
    "friends": {
      ".read": "auth != null",
      ".write": "auth != null"
    },
    "friendRequests": {
      ".read": "auth != null",
      ".write": "auth != null"
    },
    "userKhatmahs": {
      ".read": "auth != null",
      ".write": "auth != null"
    },
    "khatmahs": {
      ".read": "auth != null",
      ".write": "auth != null"
    },
    "nudges": {
      ".read": "auth != null",
      ".write": "auth != null"
    }
  }
}
```

## ٤. نسخ `firebaseConfig` ولصقه في التطبيق

1. اضغط أيقونة الترس ⚙️ فوق جنب **Project Overview** ثم **Project settings**.
2. انزل تحت عند **Your apps** واضغط أيقونة الويب `</>` وسجّل التطبيق.
3. انسخ كائن `firebaseConfig` اللي فيه:
   - `apiKey`
   - `authDomain`
   - `databaseURL`
   - `projectId`
4. افتح **«رفيق الختمة»** ← اضغط **ربط Firebase** (من شاشة الدخول أو من تبويب **الختمات وحسابي**) ← الصق الكائن ← اضغط **حفظ وتفعيل**.

بمجرد التفعيل، كل واحد يعمل حساب بإيميله و `@username` خاص بيه، يضيف التاني باليوزرنيم، ويعملوا **ختمة قراءة وتحدي** مع بعض لحظة بلحظة!
