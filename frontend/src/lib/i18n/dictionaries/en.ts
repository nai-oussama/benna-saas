/**
 * English — the source of truth for the shape of every dictionary.
 *
 * `Dictionary` is derived from this object, so `ar.ts` and `fr.ts` are
 * checked against it: a missing key, an extra key, or a phrase that takes
 * the wrong arguments is a compile error rather than a blank space
 * discovered by a diner.
 *
 * Phrases that vary get a **function**, not a placeholder string. It costs
 * nothing here and buys a lot in Arabic, where "1 item / 2 items / 5
 * items" is three different grammatical forms and no amount of
 * `{count} items` templating gets it right. Each language pluralises in
 * its own file, in its own rules.
 */
export const en = {
  common: {
    confirm: "Confirm",
    cancel: "Cancel",
    tryAgain: "Try again",
    total: "Total",
    somethingWentWrong: "Something went wrong. Please try again.",
  },

  language: {
    /** Names the control for screen readers and on the trigger's tooltip. */
    switchLanguage: "Change language",
    currentLanguage: (name: string) => `Current language: ${name}`,
  },

  orderStatus: {
    PENDING: "Pending",
    ACCEPTED: "Accepted",
    PREPARING: "Preparing",
    READY: "Ready",
    SERVED: "Served",
    PAID: "Paid",
    CANCELLED: "Cancelled",
  },

  shared: {
    live: "Live",
    connecting: "Connecting…",
    loading: {
      menu: "Loading menu",
      list: "Loading list",
      restaurants: "Loading restaurants",
      restaurant: "Loading restaurant",
      review: "Loading your review",
    },
    stars: {
      displayAria: (rating: number) => `${rating} out of 5 stars`,
      inputAria: "Rating out of 5 stars",
      starAria: (star: number) => `${star} star${star > 1 ? "s" : ""}`,
    },
  },

  customer: {
    header: {
      fallbackTitle: "Menu",
      table: (tableNumber: string) => `Table ${tableNumber}`,
      yourOrders: "Your orders",
      cartEmpty: "Cart, empty",
      cartWithItems: (count: number) =>
        `Cart, ${count} item${count === 1 ? "" : "s"}`,
    },

    callServer: {
      button: "Call server",
      titleWithTable: (tableNumber: string) =>
        `Call a server to table ${tableNumber}?`,
      titleWithoutTable: "Call a server?",
      description:
        "Someone will come over — whether nothing on the menu suits you, something isn't right with your food, or you just need a hand.",
      confirm: "Call server",
      called: "Server called",
      onTheWayNamed: (name: string) => `${name} is coming`,
      onTheWay: "On the way",
      notified: "A server has been notified.",
      rescan: "Please scan the table QR code again.",
      failed: "Couldn't reach the restaurant. Try again.",
    },

    menu: {
      searchPlaceholder: "Search the menu",
      noPhoto: "No photo",
      add: "Add",
      addAria: (name: string) => `Add ${name} to cart`,
      added: (name: string) => `Added ${name} to cart`,
      addFailed: "Couldn't add that item.",
      noMatches: "No matches",
      noMatchesDescription: (search: string) =>
        `Nothing on the menu matches "${search}".`,
      comingSoon: "Menu coming soon",
      comingSoonDescription:
        "This restaurant hasn't published any items yet. Please check back shortly.",
      clearSearch: "Clear search",
    },

    itemDetail: {
      quantity: "Quantity",
      decrease: "Decrease quantity",
      increase: "Increase quantity",
      notePlaceholder: "Add a note (e.g. no onions)",
      addToCart: (total: string) => `Add to cart · ${total}`,
      added: (quantity: number, name: string) =>
        `Added ${quantity} × ${name} to cart`,
    },

    cart: {
      empty: "Your cart is empty",
      emptyDescription: "Add something from the menu to get started.",
      browseMenu: "Browse menu",
      noLongerAvailable: "No longer available",
      each: (price: string) => `${price} each`,
      notePlaceholder: "Add a note (e.g. no onions)",
      itemCount: (count: number) => `${count} item${count === 1 ? "" : "s"}`,
      removeUnavailable: "Remove unavailable items before placing your order.",
      placeOrder: "Place order",
      removed: (name: string) => `Removed ${name}`,
      updateFailed: "Couldn't update that item.",
      noteFailed: "Couldn't save that note.",
      removeFailed: "Couldn't remove that item.",
      orderFailed: "Couldn't place your order.",
    },

    orders: {
      title: "Your orders",
      empty: "No orders yet",
      emptyDescription:
        "Anything you order from this table will show up here so you can track it.",
      browseMenu: "Browse the menu",
    },

    orderStatus: {
      title: "Order status",
      placedAt: (when: string) => `Placed ${when}`,
      details: "Order details",
      cancelled: "This order was cancelled.",
      hints: {
        PENDING: "Sent to the kitchen — waiting to be accepted.",
        ACCEPTED: "The kitchen has your order.",
        PREPARING: "Your food is being made.",
        READY: "Ready — a server is bringing it over.",
        SERVED: "Enjoy your meal!",
        PAID: "Paid. Thanks for dining with us.",
        CANCELLED: "",
      },
    },

    review: {
      thanksTitle: "Thanks for your review",
      prompt: "How was everything?",
      promptDescription: "Your feedback goes straight to the restaurant.",
      commentPlaceholder: "Add a comment (optional)",
      commentAria: "Review comment",
      submit: "Submit review",
      chooseRating: "Choose a star rating.",
      thanks: "Thanks for your feedback!",
      submitFailed: "Couldn't submit your review.",
    },

    sessionExpired: {
      title: "No active session",
      description:
        "Please scan the QR code on your table to start (or continue) an order.",
    },

    qrScan: {
      opening: "Opening the menu…",
      cantOpen: "Can't open this menu",
      unreachable:
        "Couldn't reach the restaurant. Check your connection and try again.",
      // The restaurant's subscription has lapsed. Deliberately says
      // nothing about billing: that is a conversation between the owner
      // and us, and the only thing that helps the person at the table is
      // knowing to ask a human.
      notServing:
        "This restaurant isn't taking orders right now. Please ask a member of staff.",
    },
  },

  public: {
    header: {
      brand: "Benna",
      restaurants: "Restaurants",
      staffSignIn: "Staff sign in",
    },

    footer: {
      browseFreely:
        "Browse freely — ordering starts when you scan the QR code on your table.",
      staffSignIn: "Restaurant staff sign in",
    },

    /**
     * The front door at `/`, where a visitor picks which half of the
     * product they came for. Kept deliberately plain: whatever else these
     * two people have in common, it isn't vocabulary.
     */
    start: {
      title: "Where would you like to start?",
      subtitle:
        "Benna connects diners with the restaurant they're sitting in. Tell us which side of the table you're on.",
      diner: {
        title: "I'm here to eat",
        body: "Browse restaurants, read full menus and ratings, then order from your table and follow the kitchen live.",
        perk: "No account needed",
        cta: "Browse restaurants",
        footnote:
          "Already at a table? Point your phone's camera at the QR code on it.",
      },
      owner: {
        title: "I run a restaurant",
        body: "Put your menu online, take orders straight from your tables, and run the kitchen, your team and your reviews from one dashboard.",
        perk: "Free to start, set up in minutes",
        cta: "Register my restaurant",
        haveAccount: "Already have an account?",
        signIn: "Sign in",
      },
    },

    discover: {
      eyebrow: "No sign-up, no app",
      title: "Find where to eat, then order from your table.",
      subtitle:
        "Browse the restaurants on the platform, check what diners rated them, and read the whole menu before you go.",
      howItWorks: "How ordering works",
      steps: {
        pick: {
          title: "Pick a place",
          body: "Browse by distance or rating and read the full menu before you leave the house.",
        },
        scan: {
          title: "Scan at the table",
          body: "The QR code on your table opens that restaurant's menu and tells the kitchen where you're sitting.",
        },
        order: {
          title: "Order and track",
          body: "Send your order to the kitchen and watch it move from accepted to ready, live.",
        },
      },
      bestReviewed: "Best reviewed",
      bestReviewedDescription: "Rated by diners after they paid — one review per order.",
      seeAll: "See all",
    },

    heroSearch: {
      placeholder: "Pizza, sushi, a name, an area…",
      aria: "Search restaurants by name, cuisine or area",
      search: "Search",
      nearMe: "Near me",
    },

    listing: {
      title: "Restaurants",
      description:
        "Browse menus and ratings. Ordering starts when you scan the QR code on your table.",
      searchPlaceholder: "Search restaurants, cuisines, areas",
      searchAria: "Search restaurants by name, cuisine or area",
      sortAria: "Sort restaurants",
      nearest: "Nearest",
      topRated: "Top rated",
      delivers: "Delivers",
      deliversOnly: "Showing only restaurants that deliver.",
      resultCount: (count: number, nearestFirst: boolean) =>
        `${count} restaurant${count === 1 ? "" : "s"}${
          nearestFirst ? ", nearest first" : ""
        }`,
      noMatches: "No matches",
      noneListed: "No restaurants listed yet",
      emptySearchAndDelivery: (search: string) =>
        `No restaurant that delivers matches "${search}". Try another search, or turn off the Delivers filter.`,
      emptySearch: (search: string) =>
        `Nothing matches "${search}". Try a cuisine, a name, or an area.`,
      emptyDelivery:
        "None of the listed restaurants deliver yet. They're still browsable for their menus.",
      emptyDefault: "Restaurants appear here as soon as they join the platform.",
      clearSearch: "Clear search",
      showAll: "Show all restaurants",
      locationFinding: "Finding your location…",
      locationDenied:
        "Location is blocked for this site, so these are sorted by rating. Allow location in your browser to sort by distance.",
      locationUnsupported:
        "This browser can't share a location, so these are sorted by rating.",
      locationFailed: "Couldn't get your location, so these are sorted by rating.",
    },

    card: {
      away: (distance: string) => `${distance} away`,
      delivery: "Delivery",
      new: "New",
      ratingAria: (rating: number, reviewCount: number) =>
        `Rated ${rating} out of 5 from ${reviewCount} review${
          reviewCount === 1 ? "" : "s"
        }`,
      coverAlt: (name: string) => `${name} cover photo`,
    },

    profile: {
      notFound: "Restaurant not found",
      notFoundDescription:
        "This restaurant may have closed or been removed from the platform.",
      browseRestaurants: "Browse restaurants",
      allRestaurants: "All restaurants",
      delivers: "Delivers",
      menu: "Menu",
      menuComingSoon: "Menu coming soon",
      menuComingSoonDescription: "This restaurant hasn't published any items yet.",
      reviews: "Reviews",
      noReviews: "No reviews yet",
      noReviewsDescription:
        "Diners can leave a rating once they've paid for their order.",
      eatingIn: "Eating in?",
      orderingAt: (name: string) => `Ordering at ${name}`,
      scanDescription:
        "Scan the QR code on your table to open this menu with ordering switched on. It tells the kitchen which table you're at, so there's nothing to type and no account to make.",
    },

    delivery: {
      title: "Order delivery",
      emptyDescription:
        "Add items from the menu and they'll appear here. No account needed — just your name, phone number and address.",
      removeOne: (name: string) => `Remove one ${name}`,
      addOne: (name: string) => `Add one ${name}`,
      quantityAria: (quantity: number, name: string) => `${quantity} × ${name}`,
      notesAria: (name: string) => `Notes for ${name}`,
      notesPlaceholder: "No onions…",
      yourName: "Your name",
      phone: "Phone number",
      phoneHelp: "The restaurant calls this number to confirm.",
      address: "Delivery address",
      addressPlaceholder: "Street, building, floor…",
      placeOrder: (total: string) => `Place order · ${total}`,
      paymentNote: "Payment is arranged with the restaurant on delivery.",
      failed: "Couldn't place the order. Please try again.",
      placed: "Order placed",
      willCall: (restaurantName: string) =>
        `${restaurantName} has your order and will call`,
      willCallSuffix: "to confirm it.",
      reference: "Reference",
      placeAnother: "Place another order",
      addToBasket: (name: string) => `Add ${name} to the delivery basket`,
    },
  },
};

/**
 * Deliberately no `as const` above: it would freeze every phrase into a
 * literal type, and `ar.ts` would then be required to contain the English
 * text verbatim. Widened to `string`, this is a shape the other languages
 * can actually satisfy while still catching a missing or misnamed key.
 */
export type Dictionary = typeof en;
