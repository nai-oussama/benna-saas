import type { Dictionary } from "./en";

/**
 * French, as written in Algeria. Addresses the diner with «vous» — a
 * restaurant speaking to a guest, not an app speaking to a user.
 *
 * The typed annotation is what keeps this honest: drop a key and the
 * build fails here rather than leaving a blank in the menu.
 */
export const fr: Dictionary = {
  common: {
    confirm: "Confirmer",
    cancel: "Annuler",
    tryAgain: "Réessayer",
    total: "Total",
    somethingWentWrong: "Une erreur est survenue. Veuillez réessayer.",
  },

  language: {
    switchLanguage: "Changer de langue",
    currentLanguage: (name: string) => `Langue actuelle : ${name}`,
  },

  orderStatus: {
    PENDING: "En attente",
    ACCEPTED: "Acceptée",
    PREPARING: "En préparation",
    READY: "Prête",
    SERVED: "Servie",
    PAID: "Payée",
    CANCELLED: "Annulée",
  },

  shared: {
    live: "En direct",
    connecting: "Connexion…",
    loading: {
      menu: "Chargement du menu",
      list: "Chargement de la liste",
      restaurants: "Chargement des restaurants",
      restaurant: "Chargement du restaurant",
      review: "Chargement de votre avis",
    },
    stars: {
      displayAria: (rating: number) => `${rating} étoiles sur 5`,
      inputAria: "Note sur 5 étoiles",
      starAria: (star: number) => `${star} étoile${star > 1 ? "s" : ""}`,
    },
  },

  customer: {
    header: {
      fallbackTitle: "Menu",
      table: (tableNumber: string) => `Table ${tableNumber}`,
      yourOrders: "Vos commandes",
      cartEmpty: "Panier, vide",
      cartWithItems: (count: number) =>
        `Panier, ${count} article${count === 1 ? "" : "s"}`,
    },

    callServer: {
      button: "Appeler un serveur",
      titleWithTable: (tableNumber: string) =>
        `Appeler un serveur à la table ${tableNumber} ?`,
      titleWithoutTable: "Appeler un serveur ?",
      description:
        "Quelqu'un va venir — que rien ne vous plaise sur la carte, qu'un plat ne soit pas comme il faut, ou que vous ayez simplement besoin d'aide.",
      confirm: "Appeler un serveur",
      called: "Serveur appelé",
      onTheWayNamed: (name: string) => `${name} arrive`,
      onTheWay: "En route",
      notified: "Un serveur a été prévenu.",
      rescan: "Veuillez scanner à nouveau le QR code de votre table.",
      failed: "Impossible de joindre le restaurant. Réessayez.",
    },

    menu: {
      searchPlaceholder: "Rechercher dans le menu",
      noPhoto: "Sans photo",
      add: "Ajouter",
      addAria: (name: string) => `Ajouter ${name} au panier`,
      added: (name: string) => `${name} ajouté au panier`,
      addFailed: "Impossible d'ajouter cet article.",
      noMatches: "Aucun résultat",
      noMatchesDescription: (search: string) =>
        `Rien dans le menu ne correspond à « ${search} ».`,
      comingSoon: "Menu bientôt disponible",
      comingSoonDescription:
        "Ce restaurant n'a pas encore publié de plats. Revenez bientôt.",
      clearSearch: "Effacer la recherche",
    },

    itemDetail: {
      quantity: "Quantité",
      decrease: "Diminuer la quantité",
      increase: "Augmenter la quantité",
      notePlaceholder: "Ajouter une note (ex. sans oignons)",
      addToCart: (total: string) => `Ajouter au panier · ${total}`,
      added: (quantity: number, name: string) =>
        `${quantity} × ${name} ajouté au panier`,
    },

    cart: {
      empty: "Votre panier est vide",
      emptyDescription: "Ajoutez quelque chose depuis le menu pour commencer.",
      browseMenu: "Voir le menu",
      noLongerAvailable: "Plus disponible",
      each: (price: string) => `${price} l'unité`,
      notePlaceholder: "Ajouter une note (ex. sans oignons)",
      itemCount: (count: number) => `${count} article${count === 1 ? "" : "s"}`,
      removeUnavailable:
        "Retirez les articles indisponibles avant de passer commande.",
      placeOrder: "Passer la commande",
      removed: (name: string) => `${name} retiré`,
      updateFailed: "Impossible de modifier cet article.",
      noteFailed: "Impossible d'enregistrer cette note.",
      removeFailed: "Impossible de retirer cet article.",
      orderFailed: "Impossible de passer votre commande.",
    },

    orders: {
      title: "Vos commandes",
      empty: "Aucune commande",
      emptyDescription:
        "Tout ce que vous commanderez depuis cette table apparaîtra ici pour que vous puissiez le suivre.",
      browseMenu: "Voir le menu",
    },

    orderStatus: {
      title: "Suivi de la commande",
      placedAt: (when: string) => `Passée ${when}`,
      details: "Détail de la commande",
      cancelled: "Cette commande a été annulée.",
      hints: {
        PENDING: "Envoyée en cuisine — en attente d'acceptation.",
        ACCEPTED: "La cuisine a votre commande.",
        PREPARING: "Vos plats sont en préparation.",
        READY: "Prête — un serveur vous l'apporte.",
        SERVED: "Bon appétit !",
        PAID: "Payée. Merci de votre visite.",
        CANCELLED: "",
      },
    },

    review: {
      thanksTitle: "Merci pour votre avis",
      prompt: "Comment s'est passé votre repas ?",
      promptDescription: "Votre avis va directement au restaurant.",
      commentPlaceholder: "Ajouter un commentaire (facultatif)",
      commentAria: "Commentaire de l'avis",
      submit: "Envoyer l'avis",
      chooseRating: "Choisissez une note.",
      thanks: "Merci pour votre retour !",
      submitFailed: "Impossible d'envoyer votre avis.",
    },

    sessionExpired: {
      title: "Aucune session active",
      description:
        "Scannez le QR code de votre table pour commencer (ou reprendre) une commande.",
    },

    qrScan: {
      opening: "Ouverture du menu…",
      cantOpen: "Impossible d'ouvrir ce menu",
      unreachable:
        "Impossible de joindre le restaurant. Vérifiez votre connexion et réessayez.",
      notServing:
        "Ce restaurant ne prend pas de commandes pour le moment. Adressez-vous à un membre du personnel.",
    },
  },

  public: {
    header: {
      brand: "Benna",
      restaurants: "Restaurants",
      staffSignIn: "Espace personnel",
    },

    footer: {
      browseFreely:
        "Naviguez librement — la commande commence lorsque vous scannez le QR code de votre table.",
      staffSignIn: "Connexion personnel du restaurant",
    },

    start: {
      title: "Par où souhaitez-vous commencer ?",
      subtitle:
        "Benna relie les convives au restaurant où ils sont attablés. Dites-nous de quel côté de la table vous êtes.",
      diner: {
        title: "Je viens manger",
        body: "Parcourez les restaurants, consultez les cartes et les avis, puis commandez depuis votre table et suivez la cuisine en direct.",
        perk: "Aucun compte nécessaire",
        cta: "Découvrir les restaurants",
        footnote:
          "Déjà à table ? Pointez l'appareil photo de votre téléphone vers le QR code.",
      },
      owner: {
        title: "Je gère un restaurant",
        body: "Mettez votre carte en ligne, recevez les commandes directement des tables, et pilotez la cuisine, votre équipe et vos avis depuis un seul tableau de bord.",
        perk: "Gratuit pour démarrer, installé en quelques minutes",
        cta: "Inscrire mon restaurant",
        haveAccount: "Vous avez déjà un compte ?",
        signIn: "Se connecter",
      },
    },

    discover: {
      eyebrow: "Sans inscription, sans application",
      title: "Trouvez où manger, puis commandez depuis votre table.",
      subtitle:
        "Parcourez les restaurants de la plateforme, voyez les notes des clients et lisez toute la carte avant de partir.",
      howItWorks: "Comment ça marche",
      steps: {
        pick: {
          title: "Choisissez un lieu",
          body: "Filtrez par distance ou par note et lisez toute la carte avant de sortir de chez vous.",
        },
        scan: {
          title: "Scannez à table",
          body: "Le QR code de votre table ouvre la carte du restaurant et indique à la cuisine où vous êtes assis.",
        },
        order: {
          title: "Commandez et suivez",
          body: "Envoyez votre commande en cuisine et suivez-la en direct, de l'acceptation à la préparation.",
        },
      },
      bestReviewed: "Les mieux notés",
      bestReviewedDescription:
        "Notés par les clients après paiement — un avis par commande.",
      seeAll: "Voir tout",
    },

    heroSearch: {
      placeholder: "Pizza, sushi, un nom, un quartier…",
      aria: "Rechercher un restaurant par nom, cuisine ou quartier",
      search: "Rechercher",
      nearMe: "Près de moi",
    },

    listing: {
      title: "Restaurants",
      description:
        "Parcourez les cartes et les notes. La commande commence lorsque vous scannez le QR code de votre table.",
      searchPlaceholder: "Rechercher un restaurant, une cuisine, un quartier",
      searchAria: "Rechercher un restaurant par nom, cuisine ou quartier",
      sortAria: "Trier les restaurants",
      nearest: "Les plus proches",
      topRated: "Les mieux notés",
      delivers: "Livraison",
      deliversOnly: "Seuls les restaurants qui livrent sont affichés.",
      resultCount: (count: number, nearestFirst: boolean) =>
        `${count} restaurant${count === 1 ? "" : "s"}${
          nearestFirst ? ", les plus proches d'abord" : ""
        }`,
      noMatches: "Aucun résultat",
      noneListed: "Aucun restaurant pour le moment",
      emptySearchAndDelivery: (search: string) =>
        `Aucun restaurant livrant ne correspond à « ${search} ». Essayez une autre recherche, ou désactivez le filtre Livraison.`,
      emptySearch: (search: string) =>
        `Rien ne correspond à « ${search} ». Essayez une cuisine, un nom ou un quartier.`,
      emptyDelivery:
        "Aucun des restaurants listés ne livre encore. Vous pouvez tout de même consulter leurs cartes.",
      emptyDefault:
        "Les restaurants apparaissent ici dès qu'ils rejoignent la plateforme.",
      clearSearch: "Effacer la recherche",
      showAll: "Afficher tous les restaurants",
      locationFinding: "Recherche de votre position…",
      locationDenied:
        "La localisation est bloquée pour ce site, le classement se fait donc par note. Autorisez la localisation dans votre navigateur pour trier par distance.",
      locationUnsupported:
        "Ce navigateur ne peut pas partager de position, le classement se fait donc par note.",
      locationFailed:
        "Impossible d'obtenir votre position, le classement se fait donc par note.",
    },

    card: {
      away: (distance: string) => `à ${distance}`,
      delivery: "Livraison",
      new: "Nouveau",
      ratingAria: (rating: number, reviewCount: number) =>
        `Noté ${rating} sur 5 à partir de ${reviewCount} avis`,
      coverAlt: (name: string) => `Photo de couverture de ${name}`,
    },

    profile: {
      notFound: "Restaurant introuvable",
      notFoundDescription:
        "Ce restaurant a peut-être fermé ou été retiré de la plateforme.",
      browseRestaurants: "Parcourir les restaurants",
      allRestaurants: "Tous les restaurants",
      delivers: "Livraison",
      menu: "Carte",
      menuComingSoon: "Carte bientôt disponible",
      menuComingSoonDescription:
        "Ce restaurant n'a pas encore publié de plats.",
      reviews: "Avis",
      noReviews: "Aucun avis",
      noReviewsDescription:
        "Les clients peuvent laisser une note une fois leur commande payée.",
      eatingIn: "Vous mangez sur place ?",
      orderingAt: (name: string) => `Commander chez ${name}`,
      scanDescription:
        "Scannez le QR code de votre table pour ouvrir cette carte avec la commande activée. Il indique à la cuisine à quelle table vous êtes : rien à saisir, aucun compte à créer.",
    },

    delivery: {
      title: "Commander en livraison",
      emptyDescription:
        "Ajoutez des plats depuis la carte et ils apparaîtront ici. Aucun compte nécessaire — seulement votre nom, votre téléphone et votre adresse.",
      removeOne: (name: string) => `Retirer un ${name}`,
      addOne: (name: string) => `Ajouter un ${name}`,
      quantityAria: (quantity: number, name: string) => `${quantity} × ${name}`,
      notesAria: (name: string) => `Notes pour ${name}`,
      notesPlaceholder: "Sans oignons…",
      yourName: "Votre nom",
      phone: "Numéro de téléphone",
      phoneHelp: "Le restaurant appelle ce numéro pour confirmer.",
      address: "Adresse de livraison",
      addressPlaceholder: "Rue, immeuble, étage…",
      placeOrder: (total: string) => `Commander · ${total}`,
      paymentNote: "Le paiement se fait avec le restaurant à la livraison.",
      failed: "Impossible de passer la commande. Veuillez réessayer.",
      placed: "Commande envoyée",
      willCall: (restaurantName: string) =>
        `${restaurantName} a votre commande et appellera le`,
      willCallSuffix: "pour la confirmer.",
      reference: "Référence",
      placeAnother: "Passer une autre commande",
      addToBasket: (name: string) => `Ajouter ${name} au panier de livraison`,
    },
  },
};
