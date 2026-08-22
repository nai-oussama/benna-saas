import type { Dictionary } from "./en";

/**
 * Arabic (Modern Standard, as read in Algeria).
 *
 * This file is why counts are functions rather than `{count} items`
 * templates. Arabic counts in five shapes, not two — one, two (a dual
 * form with its own ending), a few (3–10), many (11+), and a
 * back-to-singular form above 100 — and `pluralItems` below encodes that
 * properly instead of bolting an "s" onto a noun.
 *
 * Note the word order flips too: Arabic says "طاولة 4", and for 3–10 the
 * counted noun becomes plural *before* the number. Templating could never
 * have produced that from the English string.
 */

/**
 * Arabic plural for a counted noun.
 *
 * @param count   how many
 * @param one     singular ("عنصر")
 * @param two     dual ("عنصران")
 * @param few     plural used for 3–10 ("عناصر")
 * @param many    used for 11+ ("عنصرًا", accusative singular)
 */
function plural(
  count: number,
  one: string,
  two: string,
  few: string,
  many: string,
): string {
  if (count === 1) return one;
  if (count === 2) return two;

  // 3–10 take the plural; everything else from 11 up takes the accusative
  // singular. Above 100 the rule restarts from the last two digits, which
  // is why this looks at the remainder rather than the whole number.
  const lastTwo = count % 100;
  return lastTwo >= 3 && lastTwo <= 10
    ? `${count} ${few}`
    : `${count} ${many}`;
}

const items = (count: number) =>
  plural(count, "عنصر واحد", "عنصران", "عناصر", "عنصرًا");

const restaurants = (count: number) =>
  plural(count, "مطعم واحد", "مطعمان", "مطاعم", "مطعمًا");

const stars = (count: number) =>
  plural(count, "نجمة واحدة", "نجمتان", "نجوم", "نجمة");

export const ar: Dictionary = {
  common: {
    confirm: "تأكيد",
    cancel: "إلغاء",
    tryAgain: "أعد المحاولة",
    total: "الإجمالي",
    somethingWentWrong: "حدث خطأ ما. يرجى إعادة المحاولة.",
  },

  language: {
    switchLanguage: "تغيير اللغة",
    currentLanguage: (name: string) => `اللغة الحالية: ${name}`,
  },

  orderStatus: {
    PENDING: "قيد الانتظار",
    ACCEPTED: "مقبولة",
    PREPARING: "قيد التحضير",
    READY: "جاهزة",
    SERVED: "تم التقديم",
    PAID: "مدفوعة",
    CANCELLED: "ملغاة",
  },

  shared: {
    live: "مباشر",
    connecting: "جارٍ الاتصال…",
    loading: {
      menu: "جارٍ تحميل القائمة",
      list: "جارٍ تحميل اللائحة",
      restaurants: "جارٍ تحميل المطاعم",
      restaurant: "جارٍ تحميل المطعم",
      review: "جارٍ تحميل تقييمك",
    },
    stars: {
      displayAria: (rating: number) => `${rating} من 5 نجوم`,
      inputAria: "التقييم من 5 نجوم",
      starAria: (star: number) => stars(star),
    },
  },

  customer: {
    header: {
      fallbackTitle: "القائمة",
      table: (tableNumber: string) => `طاولة ${tableNumber}`,
      yourOrders: "طلباتك",
      cartEmpty: "السلة فارغة",
      cartWithItems: (count: number) => `السلة، ${items(count)}`,
    },

    callServer: {
      button: "نادِ النادل",
      titleWithTable: (tableNumber: string) =>
        `هل تريد استدعاء نادل إلى الطاولة ${tableNumber}؟`,
      titleWithoutTable: "هل تريد استدعاء نادل؟",
      description:
        "سيأتي أحدهم إليك — سواء لم يعجبك شيء في القائمة، أو لم يكن الطبق كما ينبغي، أو كنت بحاجة إلى مساعدة فقط.",
      confirm: "نادِ النادل",
      called: "تم استدعاء النادل",
      onTheWayNamed: (name: string) => `${name} في الطريق إليك`,
      onTheWay: "في الطريق",
      notified: "تم إبلاغ أحد النُدُل.",
      rescan: "يرجى مسح رمز QR الخاص بطاولتك مرة أخرى.",
      failed: "تعذّر الاتصال بالمطعم. أعد المحاولة.",
    },

    menu: {
      searchPlaceholder: "ابحث في القائمة",
      noPhoto: "بدون صورة",
      add: "أضف",
      addAria: (name: string) => `أضف ${name} إلى السلة`,
      added: (name: string) => `تمت إضافة ${name} إلى السلة`,
      addFailed: "تعذّرت إضافة هذا الصنف.",
      noMatches: "لا توجد نتائج",
      noMatchesDescription: (search: string) =>
        `لا يوجد في القائمة ما يطابق «${search}».`,
      comingSoon: "القائمة قريبًا",
      comingSoonDescription:
        "لم ينشر هذا المطعم أي أصناف بعد. يرجى العودة بعد قليل.",
      clearSearch: "امسح البحث",
    },

    itemDetail: {
      quantity: "الكمية",
      decrease: "إنقاص الكمية",
      increase: "زيادة الكمية",
      notePlaceholder: "أضف ملاحظة (مثلاً: بدون بصل)",
      addToCart: (total: string) => `أضف إلى السلة · ${total}`,
      added: (quantity: number, name: string) =>
        `تمت إضافة ${quantity} × ${name} إلى السلة`,
    },

    cart: {
      empty: "سلتك فارغة",
      emptyDescription: "أضف شيئًا من القائمة للبدء.",
      browseMenu: "تصفّح القائمة",
      noLongerAvailable: "لم يعد متوفرًا",
      each: (price: string) => `${price} للوحدة`,
      notePlaceholder: "أضف ملاحظة (مثلاً: بدون بصل)",
      itemCount: (count: number) => items(count),
      removeUnavailable: "احذف الأصناف غير المتوفرة قبل إتمام الطلب.",
      placeOrder: "أتمم الطلب",
      removed: (name: string) => `تم حذف ${name}`,
      updateFailed: "تعذّر تعديل هذا الصنف.",
      noteFailed: "تعذّر حفظ هذه الملاحظة.",
      removeFailed: "تعذّر حذف هذا الصنف.",
      orderFailed: "تعذّر إتمام طلبك.",
    },

    orders: {
      title: "طلباتك",
      empty: "لا توجد طلبات بعد",
      emptyDescription: "كل ما تطلبه من هذه الطاولة سيظهر هنا لتتابعه.",
      browseMenu: "تصفّح القائمة",
    },

    orderStatus: {
      title: "حالة الطلب",
      placedAt: (when: string) => `أُرسل ${when}`,
      details: "تفاصيل الطلب",
      cancelled: "تم إلغاء هذا الطلب.",
      hints: {
        PENDING: "أُرسل إلى المطبخ — في انتظار القبول.",
        ACCEPTED: "المطبخ استلم طلبك.",
        PREPARING: "يجري تحضير طعامك.",
        READY: "جاهز — النادل في طريقه إليك به.",
        SERVED: "بالهناء والشفاء!",
        PAID: "تم الدفع. شكرًا لزيارتك.",
        CANCELLED: "",
      },
    },

    review: {
      thanksTitle: "شكرًا على تقييمك",
      prompt: "كيف كانت التجربة؟",
      promptDescription: "يصل رأيك إلى المطعم مباشرة.",
      commentPlaceholder: "أضف تعليقًا (اختياري)",
      commentAria: "تعليق التقييم",
      submit: "أرسل التقييم",
      chooseRating: "اختر عدد النجوم.",
      thanks: "شكرًا على ملاحظاتك!",
      submitFailed: "تعذّر إرسال تقييمك.",
    },

    sessionExpired: {
      title: "لا توجد جلسة نشطة",
      description:
        "يرجى مسح رمز QR الموجود على طاولتك لبدء طلب جديد (أو متابعة طلبك).",
    },

    qrScan: {
      opening: "جارٍ فتح القائمة…",
      cantOpen: "تعذّر فتح هذه القائمة",
      unreachable: "تعذّر الاتصال بالمطعم. تحقق من اتصالك وأعد المحاولة.",
      notServing: "هذا المطعم لا يستقبل الطلبات حاليًا. يرجى سؤال أحد الموظفين.",
    },
  },

  public: {
    header: {
      brand: "بنّة",
      restaurants: "المطاعم",
      staffSignIn: "دخول الموظفين",
    },

    footer: {
      browseFreely: "تصفّح بحرية — يبدأ الطلب عند مسح رمز QR على طاولتك.",
      staffSignIn: "دخول موظفي المطعم",
    },

    start: {
      title: "من أين تحبّ أن تبدأ؟",
      subtitle:
        "«بنّة» تربط الزبون بالمطعم الذي يجلس فيه. أخبرنا على أيّ جانب من الطاولة أنت.",
      diner: {
        title: "جئت لأتناول الطعام",
        body: "تصفّح المطاعم واطّلع على القوائم والتقييمات، ثم اطلب من طاولتك وتابع تحضير طلبك مباشرة.",
        perk: "بلا حساب",
        cta: "تصفّح المطاعم",
        footnote: "أنت على الطاولة الآن؟ وجّه كاميرا هاتفك نحو رمز QR الموجود عليها.",
      },
      owner: {
        title: "أدير مطعمًا",
        body: "انشر قائمتك على الإنترنت، واستقبل الطلبات مباشرة من الطاولات، وأدر المطبخ وفريقك وتقييماتك من لوحة واحدة.",
        perk: "البداية مجانية، والإعداد في دقائق",
        cta: "سجّل مطعمي",
        haveAccount: "لديك حساب بالفعل؟",
        signIn: "تسجيل الدخول",
      },
    },

    discover: {
      eyebrow: "بلا تسجيل، بلا تطبيق",
      title: "اعثر على مكان تأكل فيه، ثم اطلب من طاولتك.",
      subtitle:
        "تصفّح مطاعم المنصة، واطّلع على تقييمات الزبائن، واقرأ القائمة كاملة قبل أن تذهب.",
      howItWorks: "كيف يتم الطلب",
      steps: {
        pick: {
          title: "اختر المكان",
          body: "رتّب حسب المسافة أو التقييم واقرأ القائمة كاملة قبل مغادرة المنزل.",
        },
        scan: {
          title: "امسح الرمز على الطاولة",
          body: "رمز QR على طاولتك يفتح قائمة ذلك المطعم ويُعلم المطبخ بمكان جلوسك.",
        },
        order: {
          title: "اطلب وتابع",
          body: "أرسل طلبك إلى المطبخ وتابعه مباشرة من القبول إلى الجاهزية.",
        },
      },
      bestReviewed: "الأعلى تقييمًا",
      bestReviewedDescription: "قيّمها الزبائن بعد الدفع — تقييم واحد لكل طلب.",
      seeAll: "عرض الكل",
    },

    heroSearch: {
      placeholder: "بيتزا، سوشي، اسم مطعم، حي…",
      aria: "ابحث عن المطاعم بالاسم أو نوع المطبخ أو الحي",
      search: "ابحث",
      nearMe: "قربي",
    },

    listing: {
      title: "المطاعم",
      description:
        "تصفّح القوائم والتقييمات. يبدأ الطلب عند مسح رمز QR على طاولتك.",
      searchPlaceholder: "ابحث عن مطاعم أو أنواع مطابخ أو أحياء",
      searchAria: "ابحث عن المطاعم بالاسم أو نوع المطبخ أو الحي",
      sortAria: "ترتيب المطاعم",
      nearest: "الأقرب",
      topRated: "الأعلى تقييمًا",
      delivers: "توصيل",
      deliversOnly: "تُعرض المطاعم التي توفّر التوصيل فقط.",
      resultCount: (count: number, nearestFirst: boolean) =>
        `${restaurants(count)}${nearestFirst ? "، الأقرب أولًا" : ""}`,
      noMatches: "لا توجد نتائج",
      noneListed: "لا توجد مطاعم مدرجة بعد",
      emptySearchAndDelivery: (search: string) =>
        `لا يوجد مطعم يوفّر التوصيل ويطابق «${search}». جرّب بحثًا آخر، أو أوقف مرشّح التوصيل.`,
      emptySearch: (search: string) =>
        `لا شيء يطابق «${search}». جرّب نوع مطبخ أو اسمًا أو حيًّا.`,
      emptyDelivery:
        "لا يوفّر أي من المطاعم المدرجة التوصيل بعد، لكن يمكنك تصفّح قوائمها.",
      emptyDefault: "تظهر المطاعم هنا فور انضمامها إلى المنصة.",
      clearSearch: "امسح البحث",
      showAll: "اعرض كل المطاعم",
      locationFinding: "جارٍ تحديد موقعك…",
      locationDenied:
        "الموقع محظور لهذا الموقع الإلكتروني، لذا الترتيب حسب التقييم. اسمح بالوصول إلى الموقع في متصفحك للترتيب حسب المسافة.",
      locationUnsupported:
        "هذا المتصفح لا يستطيع مشاركة الموقع، لذا الترتيب حسب التقييم.",
      locationFailed: "تعذّر تحديد موقعك، لذا الترتيب حسب التقييم.",
    },

    card: {
      away: (distance: string) => `على بُعد ${distance}`,
      delivery: "توصيل",
      new: "جديد",
      ratingAria: (rating: number, reviewCount: number) =>
        `التقييم ${rating} من 5 بناءً على ${reviewCount} تقييم`,
      coverAlt: (name: string) => `صورة غلاف ${name}`,
    },

    profile: {
      notFound: "المطعم غير موجود",
      notFoundDescription: "ربما أغلق هذا المطعم أو أُزيل من المنصة.",
      browseRestaurants: "تصفّح المطاعم",
      allRestaurants: "كل المطاعم",
      delivers: "توصيل",
      menu: "القائمة",
      menuComingSoon: "القائمة قريبًا",
      menuComingSoonDescription: "لم ينشر هذا المطعم أي أصناف بعد.",
      reviews: "التقييمات",
      noReviews: "لا توجد تقييمات بعد",
      noReviewsDescription: "يمكن للزبائن ترك تقييم بعد دفع طلبهم.",
      eatingIn: "ستأكل في المطعم؟",
      orderingAt: (name: string) => `الطلب في ${name}`,
      scanDescription:
        "امسح رمز QR على طاولتك لفتح هذه القائمة مع تفعيل الطلب. يُعلم المطبخ بالطاولة التي تجلس إليها، فلا شيء تكتبه ولا حساب تنشئه.",
    },

    delivery: {
      title: "اطلب توصيلًا",
      emptyDescription:
        "أضف أصنافًا من القائمة وستظهر هنا. لا حاجة إلى حساب — فقط اسمك ورقم هاتفك وعنوانك.",
      removeOne: (name: string) => `احذف واحدًا من ${name}`,
      addOne: (name: string) => `أضف واحدًا من ${name}`,
      quantityAria: (quantity: number, name: string) => `${quantity} × ${name}`,
      notesAria: (name: string) => `ملاحظات على ${name}`,
      notesPlaceholder: "بدون بصل…",
      yourName: "اسمك",
      phone: "رقم الهاتف",
      phoneHelp: "يتصل المطعم بهذا الرقم للتأكيد.",
      address: "عنوان التوصيل",
      addressPlaceholder: "الشارع، العمارة، الطابق…",
      placeOrder: (total: string) => `أتمم الطلب · ${total}`,
      paymentNote: "يتم الدفع مع المطعم عند التسليم.",
      failed: "تعذّر إتمام الطلب. يرجى إعادة المحاولة.",
      placed: "تم إرسال الطلب",
      willCall: (restaurantName: string) =>
        `استلم ${restaurantName} طلبك وسيتصل بالرقم`,
      willCallSuffix: "للتأكيد.",
      reference: "المرجع",
      placeAnother: "اطلب مرة أخرى",
      addToBasket: (name: string) => `أضف ${name} إلى سلة التوصيل`,
    },
  },
};
