# تفعيل «المنصات» في المؤثرين

الكود منشور. الباقي تفعيل الصلاحيات. المفاتيح تدخلها أنت في لوحة الإدارة › التكاملات، ولا ترسلها في أي محادثة.
بعد المفاتيح: التكاملات › المنصات › حسابات السوشل ميديا › «ربط».

## 1. تيك توك (الأسرع)
- [ ] business-api.tiktok.com/portal/apps › تطبيق الإعلانات الحالي › أضف صلاحية **TikTok One** (وقد يطلب مراجعة)
- [ ] تأكد أن للوكالة حساب TikTok One
- [ ] في الموقع: التكاملات › تيك توك › **إعادة الربط**
- لا مفاتيح جديدة.

## 2. يوتيوب
- [ ] Google Cloud › فعّل YouTube Data API v3 و YouTube Analytics API
- [ ] أنشئ OAuth Client (Web) ورابط العودة:
  `https://api.campaignshub.io/api/v1/oauth/social/youtube/callback`
- [ ] الصلاحيات: `youtube.readonly` و `yt-analytics.readonly`
- [ ] أدخل المفاتيح ثم «ربط»
- قبل تحقق جوجل: أضف بريدك كمستخدم اختبار، والربط ينتهي كل 7 أيام.

## 3. سناب
- [ ] من Ads Manager › Business Details أنشئ OAuth App (ليس من بوابة المطورين)، ورابط العودة:
  `https://api.campaignshub.io/api/v1/oauth/social/snapchat_profile/callback`
- [ ] أرسل لمندوب سناب **Client ID فقط** (بدون السر) بالنص التالي:

> Hello, please allowlist our OAuth app for the Public Profile API, including Creator Discovery.
> Client ID: <ضع المعرّف هنا>
> Use: our marketing platform (campaignshub.io) lets an agency find creators by name, category and country,
> and review their public profile statistics before proposing a paid collaboration. Read-only.

- [ ] بعد الموافقة: أدخل المفاتيح ثم «ربط»

## 4. إنستغرام
- [ ] حساب إنستغرام احترافي مربوط بصفحة فيسبوك
- [ ] سجّل الوكالة كعلامة في Instagram Creator Marketplace ووافق على شروطه
- [ ] تطبيق Meta › Facebook Login › رابط العودة:
  `https://api.campaignshub.io/api/v1/oauth/social/instagram_marketplace/callback`
- [ ] الصلاحيات: `instagram_creator_marketplace_discovery`, `instagram_basic`, `pages_show_list`, `pages_manage_metadata`, `business_management`
- [ ] أدخل المفاتيح ثم «ربط» (سوق مبدعي إنستغرام)
- [ ] قدّم App Review للوصول المتقدم. قبل الموافقة تظهر بيانات تجريبية فقط.
