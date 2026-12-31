/**
 * Native vector glyphs from lucide-react 0.525.0 (same ISC-licensed family as the website).
 * Copyright (c) Cole Bemis 2013-2022, Lucide Contributors 2022. See LUCIDE-LICENSE.txt.
 * Material names are a compatibility mapping, not mixed visual assets.
 */
package com.zylod.wholesale.ui.icons

internal object LucideGlyphs {
    fun key(name: String): String? = when (name) {
        "ArrowBack" -> "arrow-left"
        "ArrowForward" -> "arrow-right"
        "KeyboardArrowRight" -> "chevron-right"
        "Login" -> "log-in"
        "Logout" -> "log-out"
        "MenuBook" -> "book-open"
        "NavigateNext" -> "chevron-right"
        "Send" -> "send"
        "TrendingDown" -> "trending-down"
        "TrendingUp" -> "trending-up"
        "CheckCircle" -> "circle-check"
        "Favorite" -> "heart"
        "FavoriteBorder" -> "heart"
        "Star" -> "star"
        "AccountBalance" -> "landmark"
        "AccountBalanceWallet" -> "wallet"
        "Add" -> "plus"
        "AddAPhoto" -> "camera"
        "AdminPanelSettings" -> "shield-user"
        "ArrowDownward" -> "arrow-down"
        "ArrowUpward" -> "arrow-up"
        "AutoAwesome" -> "sparkles"
        "Badge" -> "badge"
        "Block" -> "ban"
        "Business" -> "building-2"
        "CalendarMonth" -> "calendar-days"
        "CalendarToday" -> "calendar"
        "CardGiftcard" -> "gift"
        "Casino" -> "dice-5"
        "Chat" -> "message-circle"
        "Check" -> "check"
        "ChevronRight" -> "chevron-right"
        "Close" -> "x"
        "CloudOff" -> "cloud-off"
        "CloudUpload" -> "cloud-upload"
        "ConfirmationNumber" -> "ticket"
        "ContentCopy" -> "copy"
        "CreditCard" -> "credit-card"
        "DarkMode" -> "moon"
        "Delete" -> "trash-2"
        "DeleteOutline" -> "trash-2"
        "Description" -> "file-text"
        "Download" -> "download"
        "Edit" -> "pencil"
        "Email" -> "mail"
        "EmojiEvents" -> "trophy"
        "ErrorOutline" -> "circle-alert"
        "Event" -> "calendar-days"
        "ExpandMore" -> "chevron-down"
        "Explore" -> "compass"
        "Factory" -> "factory"
        "Flag" -> "flag"
        "FlashOn" -> "zap"
        "FlightTakeoff" -> "plane-takeoff"
        "Folder" -> "folder"
        "Forum" -> "messages-square"
        "Gavel" -> "gavel"
        "GppMaybe" -> "shield-alert"
        "GridView" -> "layout-grid"
        "History" -> "history"
        "Home" -> "house"
        "Info" -> "info"
        "Inventory" -> "archive"
        "Inventory2" -> "package"
        "LightMode" -> "sun"
        "LocalFireDepartment" -> "flame"
        "LocalOffer" -> "tag"
        "LocalShipping" -> "truck"
        "LocationOn" -> "map-pin"
        "Lock" -> "lock-keyhole"
        "Mail" -> "mail"
        "ManageSearch" -> "list-filter"
        "Mic" -> "mic"
        "MoreVert" -> "ellipsis-vertical"
        "Newspaper" -> "newspaper"
        "Notifications" -> "bell"
        "PauseCircleOutline" -> "circle-pause"
        "People" -> "users"
        "Percent" -> "percent"
        "Person" -> "user-round"
        "Phone" -> "phone"
        "Place" -> "map-pin"
        "Public" -> "globe"
        "QrCode2" -> "scan-line"
        "ReceiptLong" -> "receipt-text"
        "Refresh" -> "refresh-cw"
        "Remove" -> "minus"
        "RequestQuote" -> "file-text"
        "Save" -> "save"
        "Savings" -> "piggy-bank"
        "Schedule" -> "clock"
        "Search" -> "search"
        "Security" -> "shield-check"
        "Sell" -> "tag"
        "Settings" -> "settings"
        "SettingsBrightness" -> "sun-moon"
        "Share" -> "share-2"
        "Shield" -> "shield"
        "ShoppingBag" -> "shopping-bag"
        "ShoppingCart" -> "shopping-cart"
        "SmartToy" -> "bot"
        "Smartphone" -> "smartphone"
        "Storefront" -> "store"
        "SupportAgent" -> "headset"
        "Tune" -> "sliders-horizontal"
        "Upload" -> "upload"
        "Verified" -> "badge-check"
        "VerifiedUser" -> "shield-check"
        "VideogameAsset" -> "gamepad-2"
        "Visibility" -> "eye"
        "VisibilityOff" -> "eye-off"
        "Wallet" -> "wallet"
        "Warning" -> "triangle-alert"
        "WorkspacePremium" -> "award"
        "Scan" -> "scan-line"
        "MoreHorizontal" -> "ellipsis"
        "Cart" -> "shopping-cart"
        "CategoryGrid" -> "layout-grid"
        "Shirt" -> "shirt"
        "Laptop" -> "laptop"
        "Cookware" -> "cooking-pot"
        "Groceries" -> "shopping-basket"
        "Beauty" -> "spray-can"
        "Package" -> "package"
        "ArrowRight" -> "arrow-right"
        "HomeActive" -> "house"
        "Message" -> "message-circle"
        "DealsTag" -> "tag"
        // Native profile, verification and settings pass semantic icon names directly.
        "AlertTriangle" -> "triangle-alert"
        "ArrowLeft" -> "arrow-left"
        "Bell" -> "bell"
        "Camera" -> "camera"
        "Circle" -> "circle"
        "CircleDot" -> "circle-dot"
        "FileText" -> "file-text"
        "Grid" -> "layout-grid"
        "Heart" -> "heart"
        "Image" -> "image"
        "Languages" -> "languages"
        "ListChecks" -> "list-checks"
        "LogIn" -> "log-in"
        "LogOut" -> "log-out"
        "MapPin" -> "map-pin"
        "MoreVertical" -> "ellipsis-vertical"
        "Pencil" -> "pencil"
        "Plus" -> "plus"
        "RefreshCw" -> "refresh-cw"
        "Trash2" -> "trash-2"
        "User" -> "user-round"
        "X" -> "x"
        "list" -> "list"
        "schedule" -> "clock"
        "settings" -> "settings"
        else -> null
    }

    fun paths(key: String): List<String>? = when (key) {
        "circle" -> listOf("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z")
        "circle-dot" -> listOf("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z", "M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z")
        "image" -> listOf("M5 3H19a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z", "M7 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z", "m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21")
        "languages" -> listOf("m5 8 6 6", "m4 14 6-6 2-3", "M2 5h12", "M7 2h1", "m22 22-5-10-5 10", "M14 18h6")
        "list-checks" -> listOf("m3 17 2 2 4-4", "m3 7 2 2 4-4", "M13 6h8", "M13 12h8", "M13 18h8")
        "list" -> listOf("M3 12h.01", "M3 18h.01", "M3 6h.01", "M8 12h13", "M8 18h13", "M8 6h13")
        "archive" -> listOf("M3 3H21Q22 3 22 4V7Q22 8 21 8H3Q2 8 2 7V4Q2 3 3 3Z", "M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8", "M10 12h4")
        "arrow-down" -> listOf("M12 5v14", "m19 12-7 7-7-7")
        "arrow-left" -> listOf("m12 19-7-7 7-7", "M19 12H5")
        "arrow-right" -> listOf("M5 12h14", "m12 5 7 7-7 7")
        "arrow-up" -> listOf("m5 12 7-7 7 7", "M12 19V5")
        "award" -> listOf("m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526", "M6 8a6 6 0 1 0 12 0a6 6 0 1 0 -12 0Z")
        "badge" -> listOf("M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z")
        "badge-check" -> listOf("M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z", "m9 12 2 2 4-4")
        "ban" -> listOf("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z", "m4.9 4.9 14.2 14.2")
        "bell" -> listOf("M10.268 21a2 2 0 0 0 3.464 0", "M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326")
        "book-open" -> listOf("M12 7v14", "M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z")
        "bot" -> listOf("M12 8V4H8", "M6 8H18Q20 8 20 10V18Q20 20 18 20H6Q4 20 4 18V10Q4 8 6 8Z", "M2 14h2", "M20 14h2", "M15 13v2", "M9 13v2")
        "building-2" -> listOf("M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z", "M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2", "M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2", "M10 6h4", "M10 10h4", "M10 14h4", "M10 18h4")
        "calendar" -> listOf("M8 2v4", "M16 2v4", "M5 4H19Q21 4 21 6V20Q21 22 19 22H5Q3 22 3 20V6Q3 4 5 4Z", "M3 10h18")
        "calendar-days" -> listOf("M8 2v4", "M16 2v4", "M5 4H19Q21 4 21 6V20Q21 22 19 22H5Q3 22 3 20V6Q3 4 5 4Z", "M3 10h18", "M8 14h.01", "M12 14h.01", "M16 14h.01", "M8 18h.01", "M12 18h.01", "M16 18h.01")
        "camera" -> listOf("M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z", "M9 13a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z")
        "check" -> listOf("M20 6 9 17l-5-5")
        "chevron-down" -> listOf("m6 9 6 6 6-6")
        "chevron-right" -> listOf("m9 18 6-6-6-6")
        "circle-alert" -> listOf("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z", "M12 8L12 12", "M12 16L12.01 16")
        "circle-check" -> listOf("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z", "m9 12 2 2 4-4")
        "circle-pause" -> listOf("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z", "M10 15L10 9", "M14 15L14 9")
        "clock" -> listOf("M12 6v6l4 2", "M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z")
        "cloud-off" -> listOf("m2 2 20 20", "M5.782 5.782A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.307-.193", "M21.532 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7.008 7.008 0 0 0 10 5.07")
        "cloud-upload" -> listOf("M12 13v8", "M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242", "m8 17 4-4 4 4")
        "compass" -> listOf("m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z", "M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z")
        "cooking-pot" -> listOf("M2 12h20", "M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8", "m4 8 16-4", "m8.86 6.78-.45-1.81a2 2 0 0 1 1.45-2.43l1.94-.48a2 2 0 0 1 2.43 1.46l.45 1.8")
        "copy" -> listOf("M10 8H20Q22 8 22 10V20Q22 22 20 22H10Q8 22 8 20V10Q8 8 10 8Z", "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2")
        "credit-card" -> listOf("M4 5H20Q22 5 22 7V17Q22 19 20 19H4Q2 19 2 17V7Q2 5 4 5Z", "M2 10L22 10")
        "dice-5" -> listOf("M5 3H19Q21 3 21 5V19Q21 21 19 21H5Q3 21 3 19V5Q3 3 5 3Z", "M16 8h.01", "M8 8h.01", "M8 16h.01", "M16 16h.01", "M12 12h.01")
        "download" -> listOf("M12 15V3", "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m7 10 5 5 5-5")
        "ellipsis" -> listOf("M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z", "M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z", "M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z")
        "ellipsis-vertical" -> listOf("M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z", "M11 5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z", "M11 19a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z")
        "eye" -> listOf("M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0", "M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z")
        "eye-off" -> listOf("M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49", "M14.084 14.158a3 3 0 0 1-4.242-4.242", "M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143", "m2 2 20 20")
        "factory" -> listOf("M12 16h.01", "M16 16h.01", "M3 19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5a.5.5 0 0 0-.769-.422l-4.462 2.844A.5.5 0 0 1 15 10.5v-2a.5.5 0 0 0-.769-.422L9.77 10.922A.5.5 0 0 1 9 10.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2z", "M8 16h.01")
        "file-text" -> listOf("M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "M14 2v4a2 2 0 0 0 2 2h4", "M10 9H8", "M16 13H8", "M16 17H8")
        "flag" -> listOf("M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528")
        "flame" -> listOf("M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z")
        "folder" -> listOf("M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z")
        "gamepad-2" -> listOf("M6 11L10 11", "M8 9L8 13", "M15 12L15.01 12", "M18 10L18.01 10", "M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z")
        "gavel" -> listOf("m14.5 12.5-8 8a2.119 2.119 0 1 1-3-3l8-8", "m16 16 6-6", "m8 8 6-6", "m9 7 8 8", "m21 11-8-8")
        "gift" -> listOf("M4 8H20Q21 8 21 9V11Q21 12 20 12H4Q3 12 3 11V9Q3 8 4 8Z", "M12 8v13", "M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7", "M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5")
        "globe" -> listOf("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z", "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20", "M2 12h20")
        "headset" -> listOf("M3 11h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Zm0 0a9 9 0 1 1 18 0m0 0v5a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3Z", "M21 16v2a4 4 0 0 1-4 4h-5")
        "heart" -> listOf("M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z")
        "history" -> listOf("M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", "M3 3v5h5", "M12 7v5l4 2")
        "house" -> listOf("M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8", "M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z")
        "info" -> listOf("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z", "M12 16v-4", "M12 8h.01")
        "landmark" -> listOf("M10 18v-7", "M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949z", "M14 18v-7", "M18 18v-7", "M3 22h18", "M6 18v-7")
        "laptop" -> listOf("M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z", "M20.054 15.987H3.946")
        "layout-grid" -> listOf("M4 3H9Q10 3 10 4V9Q10 10 9 10H4Q3 10 3 9V4Q3 3 4 3Z", "M15 3H20Q21 3 21 4V9Q21 10 20 10H15Q14 10 14 9V4Q14 3 15 3Z", "M15 14H20Q21 14 21 15V20Q21 21 20 21H15Q14 21 14 20V15Q14 14 15 14Z", "M4 14H9Q10 14 10 15V20Q10 21 9 21H4Q3 21 3 20V15Q3 14 4 14Z")
        "list-filter" -> listOf("M3 6h18", "M7 12h10", "M10 18h4")
        "lock-keyhole" -> listOf("M11 16a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z", "M5 10H19Q21 10 21 12V20Q21 22 19 22H5Q3 22 3 20V12Q3 10 5 10Z", "M7 10V7a5 5 0 0 1 10 0v3")
        "log-in" -> listOf("m10 17 5-5-5-5", "M15 12H3", "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4")
        "log-out" -> listOf("m16 17 5-5-5-5", "M21 12H9", "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4")
        "mail" -> listOf("m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7", "M4 4H20Q22 4 22 6V18Q22 20 20 20H4Q2 20 2 18V6Q2 4 4 4Z")
        "map-pin" -> listOf("M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0", "M9 10a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z")
        "message-circle" -> listOf("M7.9 20A9 9 0 1 0 4 16.1L2 22Z")
        "messages-square" -> listOf("M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z", "M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1")
        "mic" -> listOf("M12 19v3", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 2H12Q15 2 15 5V12Q15 15 12 15H12Q9 15 9 12V5Q9 2 12 2Z")
        "minus" -> listOf("M5 12h14")
        "moon" -> listOf("M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z")
        "newspaper" -> listOf("M15 18h-5", "M18 14h-8", "M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2", "M11 6H17Q18 6 18 7V9Q18 10 17 10H11Q10 10 10 9V7Q10 6 11 6Z")
        "package" -> listOf("M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z", "M12 22V12", "M3.29 7 12 12 20.71 7", "m7.5 4.27 9 5.15")
        "pencil" -> listOf("M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z", "m15 5 4 4")
        "percent" -> listOf("M19 5L5 19", "M4 6.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z", "M15 17.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z")
        "phone" -> listOf("M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384")
        "piggy-bank" -> listOf("M11 17h3v2a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-3a3.16 3.16 0 0 0 2-2h1a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1h-1a5 5 0 0 0-2-4V3a4 4 0 0 0-3.2 1.6l-.3.4H11a6 6 0 0 0-6 6v1a5 5 0 0 0 2 4v3a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1z", "M16 10h.01", "M2 8v1a2 2 0 0 0 2 2h1")
        "plane-takeoff" -> listOf("M2 22h20", "M6.36 17.4 4 17l-2-4 1.1-.55a2 2 0 0 1 1.8 0l.17.1a2 2 0 0 0 1.8 0L8 12 5 6l.9-.45a2 2 0 0 1 2.09.2l4.02 3a2 2 0 0 0 2.1.2l4.19-2.06a2.41 2.41 0 0 1 1.73-.17L21 7a1.4 1.4 0 0 1 .87 1.99l-.38.76c-.23.46-.6.84-1.07 1.08L7.58 17.2a2 2 0 0 1-1.22.18Z")
        "plus" -> listOf("M5 12h14", "M12 5v14")
        "receipt-text" -> listOf("M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z", "M14 8H8", "M16 12H8", "M13 16H8")
        "refresh-cw" -> listOf("M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", "M21 3v5h-5", "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", "M8 16H3v5")
        "save" -> listOf("M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7", "M7 3v4a1 1 0 0 0 1 1h7")
        "scan-line" -> listOf("M3 7V5a2 2 0 0 1 2-2h2", "M17 3h2a2 2 0 0 1 2 2v2", "M21 17v2a2 2 0 0 1-2 2h-2", "M7 21H5a2 2 0 0 1-2-2v-2", "M7 12h10")
        "search" -> listOf("m21 21-4.34-4.34", "M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0Z")
        "send" -> listOf("M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z", "m21.854 2.147-10.94 10.939")
        "settings" -> listOf("M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z", "M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z")
        "share-2" -> listOf("M15 5a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z", "M3 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z", "M15 19a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z", "M8.59 13.51L15.42 17.49", "M15.41 6.51L8.59 10.49")
        "shield" -> listOf("M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z")
        "shield-alert" -> listOf("M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z", "M12 8v4", "M12 16h.01")
        "shield-check" -> listOf("M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z", "m9 12 2 2 4-4")
        "shield-user" -> listOf("M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z", "M6.376 18.91a6 6 0 0 1 11.249.003", "M8 11a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z")
        "shirt" -> listOf("M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z")
        "shopping-bag" -> listOf("M16 10a4 4 0 0 1-8 0", "M3.103 6.034h17.794", "M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z")
        "shopping-basket" -> listOf("m15 11-1 9", "m19 11-4-7", "M2 11h20", "m3.5 11 1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4", "M4.5 15.5h15", "m5 11 4-7", "m9 11 1 9")
        "shopping-cart" -> listOf("M7 21a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z", "M18 21a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z", "M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12")
        "sliders-horizontal" -> listOf("M21 4L14 4", "M10 4L3 4", "M21 12L12 12", "M8 12L3 12", "M21 20L16 20", "M12 20L3 20", "M14 2L14 6", "M8 10L8 14", "M16 18L16 22")
        "smartphone" -> listOf("M7 2H17Q19 2 19 4V20Q19 22 17 22H7Q5 22 5 20V4Q5 2 7 2Z", "M12 18h.01")
        "sparkles" -> listOf("M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z", "M20 3v4", "M22 5h-4", "M4 17v2", "M5 18H3")
        "spray-can" -> listOf("M3 3h.01", "M7 5h.01", "M11 7h.01", "M3 7h.01", "M7 9h.01", "M3 11h.01", "M15 5h4v4h-4Z", "m19 9 2 2v10c0 .6-.4 1-1 1h-6c-.6 0-1-.4-1-1V11l2-2", "m13 14 8-2", "m13 19 8-2")
        "star" -> listOf("M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z")
        "store" -> listOf("m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7", "M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8", "M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4", "M2 7h20", "M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7")
        "sun" -> listOf("M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z", "M12 2v2", "M12 20v2", "m4.93 4.93 1.41 1.41", "m17.66 17.66 1.41 1.41", "M2 12h2", "M20 12h2", "m6.34 17.66-1.41 1.41", "m19.07 4.93-1.41 1.41")
        "sun-moon" -> listOf("M12 2v2", "M13 8.129A4 4 0 0 1 15.873 11", "m19 5-1.256 1.256", "M20 12h2", "M9 8a5 5 0 1 0 7 7 7 7 0 1 1-7-7")
        "tag" -> listOf("M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z", "M7 7.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0Z")
        "ticket" -> listOf("M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z", "M13 5v2", "M13 17v2", "M13 11v2")
        "trash-2" -> listOf("M3 6h18", "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6", "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2", "M10 11L10 17", "M14 11L14 17")
        "trending-down" -> listOf("M16 17h6v-6", "m22 17-8.5-8.5-5 5L2 7")
        "trending-up" -> listOf("M16 7h6v6", "m22 7-8.5 8.5-5-5L2 17")
        "triangle-alert" -> listOf("m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3", "M12 9v4", "M12 17h.01")
        "trophy" -> listOf("M10 14.66v1.626a2 2 0 0 1-.976 1.696A5 5 0 0 0 7 21.978", "M14 14.66v1.626a2 2 0 0 0 .976 1.696A5 5 0 0 1 17 21.978", "M18 9h1.5a1 1 0 0 0 0-5H18", "M4 22h16", "M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z", "M6 9H4.5a1 1 0 0 1 0-5H6")
        "truck" -> listOf("M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2", "M15 18H9", "M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14", "M15 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z", "M5 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z")
        "upload" -> listOf("M12 3v12", "m17 8-5-5-5 5", "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4")
        "user-round" -> listOf("M7 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z", "M20 21a8 8 0 0 0-16 0")
        "users" -> listOf("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M16 3.128a4 4 0 0 1 0 7.744", "M22 21v-2a4 4 0 0 0-3-3.87", "M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z")
        "wallet" -> listOf("M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1", "M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4")
        "x" -> listOf("M18 6 6 18", "m6 6 12 12")
        "zap" -> listOf("M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z")
        else -> null
    }
}
