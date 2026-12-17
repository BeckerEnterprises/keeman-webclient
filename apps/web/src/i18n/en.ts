import type de from "./de";

/** English texts; same keys as de.ts (checked by a test). */
const en: typeof de = {
  app: {
    name: "KeeMan",
    tagline: "Self-hosted password manager",
  },
  common: {
    cancel: "Cancel",
    retry: "Try again",
    save: "Save",
    close: "Close",
    print: "Print",
    show: "Show",
    hide: "Hide",
    working: "Please wait…",
    reload: "Reload",
    understood: "Understood",
    edit: "Edit",
    delete: "Delete",
    rename: "Rename",
  },
  nav: {
    entries: "Entries",
    home: "Databases",
    account: "Account",
    lock: "Lock",
    logout: "Log out",
    main: "Main navigation",
  },
  theme: {
    label: "Appearance",
    system: "Like system",
    light: "Light",
    dark: "Dark",
  },
  language: {
    label: "Language",
    de: "Deutsch",
    en: "English",
  },
  footer: {
    source: "Source code",
    webclient: "Web client",
    server: "Server",
  },
  start: {
    loading: "Connecting…",
    unreachableTitle: "Server not reachable",
    unreachableText:
      "The KeeMan server is not answering right now. Check the connection and try again.",
    configTitle: "Invalid configuration",
    configText:
      "The file config.json is missing or invalid. Please contact the administrators.",
    forbiddenTitle: "Configuration error",
    forbiddenText:
      "The server rejects this address (origin not allowed). Please contact the administrators.",
    versionTitle: "Server version not supported",
    versionText: "This web client does not match the version of the server.",
    cryptoTitle: "Cryptography not available",
    cryptoText:
      "The browser could not load the encryption library. Please use a current browser.",
    integrityTitle: "Data does not fit together",
    integrityText:
      "The server delivered account data that does not fit together. For your safety you were logged out. Please contact the administrators.",
    toLogin: "Go to login",
  },
  login: {
    title: "Log in",
    email: "E-mail address",
    password: "Master password",
    submit: "Log in",
    busy: "Logging in…",
    toRegister: "Create a new account with an invitation",
    expired: "The session has expired. Please log in again.",
    forgot: "Forgot your master password?",
    forgotHint: "Recover with the recovery key",
  },
  secondFactor: {
    title: "Second factor",
    totpLabel: "Code from the authenticator app (6 digits)",
    backupLabel: "Backup code",
    submit: "Confirm",
    busy: "Checking…",
    passkeyIntro:
      "Confirm the login with your passkey (for example fingerprint, face recognition or security key).",
    usePasskeyNow: "Confirm with passkey",
    useTotp: "Use a code from the authenticator app",
    usePasskey: "Use a passkey",
    useBackupCode: "Use a backup code",
    passkeyUnsupported:
      "This browser does not support passkeys. Use a code or another browser.",
    expired: "The time for the second factor has run out. Please log in again.",
  },
  register: {
    title: "Create account",
    intro:
      "All data is encrypted on this device. Without the master password or the recovery key nobody can read it, not even the server.",
    inviteCode: "Invitation code",
    email: "E-mail address",
    password: "Master password",
    confirm: "Repeat master password",
    submit: "Create account",
    busy: "Creating account…",
    retryInfo:
      "The connection was interrupted. The account may already have been created. “Try again” sends the same request once more.",
    abandon: "Cancel and start over",
    toLogin: "Already have an account? Log in",
  },
  recovery: {
    title: "Your recovery key",
    intro:
      "This key gives you access to your data if you forget the master password. It is as powerful as your master password.",
    keep: "Print it or write it down and keep it offline in a safe place. It is shown only now.",
    groups: "Recovery key in 14 groups",
    confirmLabel: "Type the last group to confirm",
    confirm: "I have saved the recovery key",
    wrong: "The group you typed does not match the last group.",
    leave: "The recovery key is not confirmed yet. Really leave this page?",
    saving: "Saving the confirmation…",
  },
  unlock: {
    title: "Unlock",
    intro: "Logged in as {email}",
    password: "Master password",
    submit: "Unlock",
    busy: "Unlocking…",
    logout: "Log out",
    forgot: "Forgot your master password?",
    forgotHint: "Log out and recover with the recovery key",
  },
  recover: {
    title: "Recover account",
    intro:
      "With the recovery key you set a new master password. Your data stays.",
    email: "E-mail address",
    key: "Recovery key (14 groups; spaces and hyphens are ignored)",
    start: "Continue",
    busy: "Checking…",
    passwordIntro: "Choose a new master password.",
    effects:
      "Afterwards all other devices are signed out. The two-factor login stays.",
    password: "New master password",
    confirm: "Repeat the new master password",
    next: "Continue to the new recovery key",
    preparing: "Deriving keys…",
    newKeyIntro:
      "You get a new recovery key; the previous one stops working when you finish.",
    finish: "Recovery key saved, finish the recovery",
    finishing: "Finishing…",
    retryInfo:
      "The connection was interrupted. The recovery may already be finished. “Retry” sends the same request again.",
    leave: "The recovery is not finished yet. Really leave the page?",
    toLogin: "Back to login",
  },
  vaults: {
    settings: "Settings",
    open: "Open in the main view",
    icon: "Icon of the database",
    iconDefault: "Default icon",
    recycleBinEnabled: "Use a recycle bin",
    historyMaxItems: "Earlier states per entry (0–100)",
    title: "Databases",
    defaultName: "Personal",
    recycleBin: "Recycle Bin",
    loading: "Loading…",
    unnamed: "(unnamed)",
    empty: "You have no database yet. Create one below.",
    firstCreating: "Your first database is being created…",
    firstFailed: "The first database could not be created.",
    create: "New database",
    createSubmit: "Create database",
    name: "Name",
    description: "Description",
    useColor: "Own colour",
    color: "Colour",
    moveUp: "Move up",
    moveDown: "Move down",
    corrupt: "Corrupt objects: {count}",
    keyRollback:
      "This includes an older key version of the database: removed members could read what would be written now. Confirm only if the server was restored from a backup.",
    rollback:
      "The server delivered older data than last seen on this device. The database is read-only until you confirm. This can be an error or an attack on the server.",
    manifest: {
      withheld:
        "The server is withholding data: what it delivered does not match the manifest of this database. The database is read-only. This can be an error or an attack on the server; compare with another device.",
      missing: "Missing: {count}",
      differs: "A different version than in the manifest: {count}",
      unlisted: "Not in the manifest: {count}",
      corrupt: "Manifest corrupt: {count}",
      confirm:
        "Accept the delivered state? Missing objects then count as gone, and the manifest is written anew. Compare with another device first.",
    },
    roles: {
      rollback: "The server delivered an older owner list.",
      fork: "The owner list is contradictory.",
      invalid: "The owner list is contradictory.",
      blocked:
        "Until you confirm, the database is read-only, and this device accepts no new keys and changes no roles. This may be an error, a restore of the server from a backup, or an attack; ask another owner.",
      owners: "Owners according to the server:",
      newOwners: "New since your last state:",
      ackTitle: "Take over the owner list",
      ackText:
        "The delivered owner list becomes your new state. Take it over only if another owner confirms that it is right.",
      unanchored:
        "This database now has a signed owner list. Take it over only if these are the owners:",
      take: "Take over",
      verifyOwners:
        "Compare the fingerprints of the other owners so that the owner list of this database can be signed.",
      mismatch:
        "The server names other owners than the signed list. The signed list counts.",
      unknown: "(unknown)",
      missingCode:
        "A member knows a newer owner list that the server does not deliver to this device (code {code}).",
      mismatchCode:
        "The owner list is contradictory: a member has a different state code ({code}).",
      otherDevices:
        "Check your other devices too; the server might keep the warning from them.",
      ackCompare:
        "Overrules the member's code and takes over the delivered owner list. Do that only once you have made sure the code was mistyped or the list is right.",
      tree: "Warning about the owner list",
      ownerUnverified: "{name} (the server's information, not verified)",
      unavailable:
        "The owner list could not be loaded. The database is read-only until it loads; until then this device accepts no new keys and changes no roles.",
    },
    status: {
      loading: "Loading…",
      error: "This database could not be loaded.",
      corrupt: "The key of this database cannot be decrypted (corrupt).",
    },
    connection: {
      online: "Connected",
      connecting: "Connecting…",
      offline: "Not connected",
    },
    deleteTitle: "Delete database",
    deleteText:
      "The database “{name}” is deleted for good with all groups and entries, also for all members. To confirm, type its name and enter the master password.",
    deleteConfirmName: "Name of the database",
    deletePassword: "Master password",
    deleteSubmit: "Delete for good",
  },
  vault: {
    back: "Back to the databases",
    readOnly: "This database is read-only.",
    notFound: "This database does not exist (any more).",
    corruptTitle: "Corrupt objects",
    corruptText:
      "These objects could not be decrypted or validated. They are not changed.",
    corruptItem: "{type} {id}: {reason}",
    unverified:
      "Unverified: this database has no manifest yet, so whether the server delivers everything cannot be checked.",
    manifestTitle: "Differences from the manifest",
    manifestText:
      "These objects are missing, come in a different version than in the manifest or are not listed in it.",
    manifestItem: "{type} {id}: {reason}",
    manifestReasons: {
      missing: "missing",
      differs: "different version",
      unlisted: "not in the manifest",
      corrupt: "corrupt",
    },
    icons: {
      title: "Custom icons",
      count: "{count} custom icons.",
      unused: "Unused: {count}.",
      blockedCorrupt:
        "Corrupt objects might use icons, so no icons can be removed right now.",
      remove: "Remove unused icons",
      confirm:
        "{count} icons that no entry, group or earlier state uses are removed for good.",
      removeConfirm: "Remove",
      removed: "{count} icons were removed.",
    },
    reasons: {
      no_key: "key missing",
      old_key: "older key version, no key",
      new_key: "newer key version, no key",
      no_data: "no data",
      dropped: "dropped by a rotation",
      format: "invalid format",
      auth: "authentication failed",
      padding: "invalid padding",
      encoding: "invalid encoding",
      validation: "invalid content",
    },
  },
  main: {
    toolbar: "Tools",
    back: "Back",
    search: "Search",
    scope: "Search scope",
    scopes: {
      group: "This group",
      vault: "This database",
      all: "All databases",
    },
    includeTrash: "Include recycle bin",
    newEntry: "New entry",
    newGroup: "New group",
    newSection: "New section",
    subgroups: "Entries of subgroups",
    detailBottom: "Show details below",
    detailRight: "Show details on the right",
  },
  tree: {
    label: "Groups",
    menu: "Group",
    unnamed: "(no name)",
    newName: "New name",
    orphan: "orphaned",
    cycle: "cycle",
    missingRoot: "root group missing",
    rootName: "Root",
    newGroup: "New group",
    newEntry: "New entry",
    properties: "Properties…",
    rename: "Rename",
    move: "Move to…",
    up: "Move up",
    down: "Move down",
    delete: "Delete",
    restore: "Restore",
    deletePermanently: "Delete permanently",
    emptyBin: "Empty recycle bin",
    database: "Database settings",
    repair: "Repair",
  },
  list: {
    label: "Entries",
    results: "Search results",
    icon: "Icon",
    columns: {
      position: "No.",
      positionLong: "Number in the group's order",
      totp: "TOTP",
      title: "Title",
      username: "User name",
      url: "URL",
      modified: "Modified",
      path: "Path",
    },
    empty: "No entries in this group.",
    noResults: "Nothing found.",
    sortToMove: "Sort by No. to move entries.",
    entryMenu: {
      label: "Entry",
      edit: "Edit",
      delete: "Delete",
    },
    section: {
      new: "New section",
      name: "Name",
      nameHint: "Without a name only a line shows.",
      unnamed: "Section without a name",
      menu: "Section",
      rename: "Rename",
      up: "Move up",
      down: "Move down",
      dissolve: "Dissolve section",
      dissolveTop:
        "“{name}” is dissolved. Its entries stay in the group and go to the end of the entries without a section.",
      dissolveInto:
        "“{name}” is dissolved. Its entries stay in the group and go to the end of “{above}”.",
    },
  },
  entry: {
    detail: "Details",
    none: "No entry selected.",
    missing: "This entry does not exist (any more).",
    untitled: "(no title)",
    title: "Title",
    username: "User name",
    password: "Password",
    url: "URL",
    notes: "Notes",
    tags: "Tags",
    expires: "Expires",
    expired: "expired",
    fields: "Fields",
    icon: "Icon",
    metadata: "History",
    created: "Created: {date}",
    modified: "Modified: {date} by {name}",
    unknown: "unknown",
    me: "me",
    member: "member {id}",
    show: "Show {field}",
    hide: "Hide {field}",
    copy: "Copy {field}",
    edit: "Edit",
    details: "Details",
    history: "History ({count})",
    rollback:
      "The server delivered an older version of this entry. It is read-only until you acknowledge the warning at the database.",
    newerSchema: "This entry comes from a newer version and is read-only here.",
    superseded:
      "Newer version corrupt: this is the last valid version, read-only. The corrupt one is in the list of corrupt objects of the database.",
    invalid: "This entry contains {count} invalid elements and is read-only.",
    removeInvalid: "Remove invalid elements",
    removeInvalidText:
      "The invalid elements are removed from the entry and its history. This cannot be undone.",
    reference: "Reference",
    refWarning: {
      cycle: "Circular reference: a reference leads back to itself and stays.",
      missing: "A reference points to no entry of this database.",
      too_complex:
        "Too many references: the value is shown as stored, without resolving them.",
    },
  },
  ssh: {
    label: "SSH",
    host: "Host",
    port: "Port",
    path: "Directory",
    hostPlaceholder: "server.example.org",
    pathPlaceholder: "empty = home directory",
    pasteHint:
      "Tip: pasting “user{'@'}host:port” into the Host field fills in the fields.",
    invalid:
      "The stored SSH access is invalid. It stays unchanged until you enter a new one here or remove it.",
    invalidDetail: "The stored SSH access is invalid.",
    remove: "Remove SSH access",
    copyCommand: "Copy ssh command",
    connect: "Connect",
    hostKeys: {
      label: "Host keys",
      none: "No trusted host key yet. KeeMan asks at the first connection.",
      remove: "Remove host key",
      dropping:
        "Host or port changed: the keys of the previous target are removed when saving.",
      paste: "Paste host keys",
      placeholder: "Lines from ssh-keyscan, known_hosts or a .pub file",
      add: "Add",
      added: "One key added. | {count} keys added.",
      noneAdded: "No new key found.",
      skipped:
        "One line without a key skipped. | {count} lines without a key skipped.",
      full: "More than 8 keys are not possible.",
      hint: "It is safest to add the key here before the first connection, for example from “ssh-keyscan -p <port> <host>” on a computer you trust.",
    },
    key: {
      label: "Login with a key",
      none: "No key: the login uses the password.",
      generate: "Generate key",
      import: "Import key…",
      importText: "Private key",
      importPlaceholder:
        "-----BEGIN OPENSSH PRIVATE KEY----- (PEM or PKCS#8 too)",
      importFile: "Load from file…",
      importApply: "Apply",
      passphrase: "Passphrase of the key",
      publicLine: "For ~/.ssh/authorized_keys on the server:",
      copyLine: "Copy public key",
      copyPrivate: "Copy private key",
      remove: "Remove key",
      encrypted:
        "The key is protected with a passphrase; KeeMan tries the entry's password for it first.",
      working: "One moment…",
      hint: "The private key is made only in the browser and stored encrypted in the entry; the KeeMan server never gets it.",
      withKey: "with key",
      install: "Install key on the server",
      saveFirst:
        "Save first to install: installing uses the access, user and password as stored.",
      installTitle: "Key → {target}",
      installed: "Key installed. The next login uses the key.",
      installFailed:
        "Key not installed (status {status}). The output above says why.",
      errors: {
        invalid:
          "This is no readable private key (OpenSSH, PEM or PKCS#8, at most 16 KiB).",
        passphrase: "The passphrase does not fit.",
        unsupported:
          "This key type is not supported: only Ed25519, ECDSA (P-256, P-384, P-521) and RSA from 2048 bits.",
        failed: "The SSH core could not be loaded. Please reload the page.",
      },
    },
  },
  terminal: {
    label: "Terminals",
    close: "Close",
    closeTab: "Close terminal {target}",
    collapse: "Collapse terminal",
    expand: "Expand terminal",
    reconnect: "Connect again",
    connecting: "Connecting to {target} …",
    installing: "Installing the key on {target} …",
    password: "Password",
    passphrase: "Passphrase of the key",
    phase: {
      connecting: "connecting",
      verifying: "checking the host",
      login: "logging in",
      open: "connected",
      ended: "ended",
    },
    end: {
      closed: "Connection closed",
      exited: "Session ended",
      disconnected: "Connection lost",
      not_allowed: "This target is not allowed",
      unknown_host: "Host not found",
      refused: "Connection refused",
      timeout: "Timed out",
      not_ssh: "No SSH server on this port",
      too_many: "Too many connections, please wait a moment",
      idle: "Disconnected after inactivity",
      session: "The session has expired",
      unavailable: "The server does not offer SSH connections right now",
      host_key_changed: "Stopped: the host key has changed",
      host_key_rejected: "Stopped: host key not trusted",
      auth_failed: "Login refused",
      cancelled: "Login cancelled",
      invalid_host: "The host cannot be used",
      error: "Error in the SSH core",
    },
    hostKey: {
      title: "New host key",
      text: "First connection to {target}. The host shows this key:",
      hint: "Compare the fingerprint with the host, for example with “ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub”. If it does not match, someone may have taken over the connection.",
      trust: "Trust and connect",
    },
    changed: {
      title: "The host key has changed",
      text: "The host shows a different key than the stored one. Someone may have taken over the connection. The password was not sent.",
      presented: "Shown:",
      stored: "Stored:",
      edit: "View in the editor",
    },
  },
  totp: {
    label: "TOTP",
    copy: "Copy TOTP code",
    copyNext: "Copy next TOTP code",
    next: "Next:",
    remaining: "Valid for {seconds} more seconds",
    unsupported: "{type} is not supported in this version; the value is kept.",
    invalid: "The TOTP value is invalid; it is kept.",
    kinds: { hotp: "HOTP", steam: "Steam" },
  },
  url: {
    open: "Open URL",
    copy: "Copy resolved URL",
    preview: "Resolved URL",
    secret:
      "The URL contains a password or protected value. It ends up in the browser history and in the server logs of the target.",
    missing: "A placeholder or reference was not found and stays as it is.",
    problem: {
      cycle: "Circular reference: the URL refers to itself. It is not opened.",
      placeholder_in_scheme:
        "The scheme of the URL (such as https) must not come from a placeholder.",
      invalid_host:
        "A value in the host name contains spaces or separators of a URL.",
      invalid_url: "The resolved URL is invalid and is not opened.",
      too_complex:
        "Too many references: the URL is not resolved and not opened.",
      scheme_forbidden:
        "This scheme is never opened, for security. Copying still works.",
      scheme_not_allowed:
        "This scheme is not allowed. You choose allowed schemes in the settings.",
    },
  },
  history: {
    label: "Earlier states",
    empty: "No earlier states yet.",
    conflict: "Conflict",
    unreadable: "This state cannot be read.",
    restore: "Restore this state",
    notRestorable: "This state comes from a newer version.",
    restoreTitle: "Restore state",
    restoreText:
      "The state of {date} becomes the current one. The present state stays in the history.",
  },
  attachments: {
    title: "Attachments",
    none: "No attachments yet.",
    unnamed: "(no name)",
    preview: "Preview",
    download: "Download {name}",
    remove: "Remove {name}",
    add: "Add files",
    hint: "Drop or choose files; at most {size} per file and {count} attachments per entry. Files are encrypted and uploaded at once and saved with the entry.",
    hintNoLimit:
      "Drop or choose files; at most {count} attachments per entry. Files are encrypted and uploaded at once and saved with the entry.",
    uploading: "Uploading {name}",
    waiting: "You can save once all uploads are done.",
  },
  editor: {
    new: "New entry",
    edit: "Edit entry",
    section: "Section",
    tabs: {
      general: "General",
      ssh: "SSH",
      totp: "TOTP",
      fields: "Fields",
      attachments: "Attachments",
      icon: "Icon",
    },
    leave: "Your changes are not saved yet. Leave anyway?",
    addTag: "Add tag",
    removeTag: "Remove tag {tag}",
    fieldName: "Field name",
    fieldValue: "Value {name}",
    protected: "protected",
    fieldUp: "Move field {name} up",
    fieldDown: "Move field {name} down",
    fieldRemove: "Remove field {name}",
    addField: "Add field",
    iconDefault: "Default of the group",
    problems: {
      field_name_empty: "The field name is missing.",
      field_name_too_long: "The field name is longer than 128 characters.",
      field_name_reserved:
        "This name is reserved (Title, UserName, Password, URL, Notes, otp, ssh).",
      field_name_duplicate: "This field name exists already.",
      too_many_fields: "At most 100 fields.",
      too_many_attachments: "At most 50 attachments per entry.",
      tag_invalid:
        "Tags must not be empty, contain a comma or semicolon, or be longer than 128 characters.",
      tag_duplicate: "This tag exists already.",
      expires_invalid: "The expiry date is invalid.",
      otp_invalid: "The TOTP value is invalid.",
      otp_unsupported: "HOTP and Steam are not supported in this version.",
      otp_migration:
        "Exports from Google Authenticator are not supported in this version.",
      ssh_host_missing: "Please enter a host.",
      ssh_host_invalid:
        "The host may only contain letters, digits, dot, hyphen and underscore and must not start with a hyphen; IPv6 addresses without square brackets.",
      ssh_port_invalid: "The port must be a number from 1 to 65535.",
      ssh_path_invalid:
        "The directory may be at most 4096 characters long and must not contain control characters.",
      ssh_key_invalid:
        "The private key is invalid. Generate or import a new one, or remove it.",
    },
  },
  totpEditor: {
    none: "No TOTP is set up for this entry.",
    current: "{type}, {count} digits, {seconds} s",
    compare: "Compare the code with the service before you save.",
    remove: "Remove TOTP",
    uriTitle: "Paste a URI",
    uri: "otpauth URI",
    apply: "Apply",
    qrTitle: "QR code",
    qrFile: "Choose an image with a QR code",
    qrHint:
      "Or drop an image here or paste it with Ctrl+V (e.g. a screenshot).",
    reading: "Reading the QR code…",
    noQr: "No QR code was found in this image.",
    badImage: "This image cannot be read.",
    migration:
      "Exports from Google Authenticator (otpauth-migration) are not supported in this version. Please use the service's own QR code.",
    manualTitle: "Manual",
    secret: "Secret (Base32)",
    advanced: "Advanced",
    algorithm: "Algorithm",
    digits: "Digits (6–8)",
    period: "Period in seconds (15–300)",
    problems: {
      not_otpauth: "This is no otpauth URI for TOTP.",
      secret: "The secret is no valid Base32.",
      algorithm: "The algorithm is not supported (SHA1, SHA256, SHA512).",
      digits:
        "The digits must be between 6 and 8, the period between 15 and 300 seconds.",
      period: "The period must be between 15 and 300 seconds.",
    },
  },
  generator: {
    title: "Password generator",
    open: "Generate password",
    again: "Generate again",
    bits: "Strength: {bits} bits",
    short: "Shorter than 12 characters is weak.",
    mode: "Kind",
    chars: "Characters",
    words: "Passphrase",
    length: "Length",
    classes: "Character classes",
    symbols: "Symbols",
    lookalikes: "Exclude look-alike characters",
    wordCount: "Number of words",
    separator: "Separator",
    capitalize: "Capitalise words",
    invalid: "These settings are invalid.",
    use: "Use",
    saveDefault: "Save as default",
    saved: "Saved as default.",
  },
  groupDialog: {
    new: "New group",
    edit: "Group properties",
    name: "Name",
    icon: "Icon",
    defaultEntryIcon: "Icon for new entries",
    inherit: "From the parent group",
  },
  moveDialog: {
    title: "Move to…",
    target: "Target",
    move: "Move",
    acrossTitle: "Move to another database",
    across:
      "The entries are created again in the other database and deleted here.",
    acrossShared:
      "The entries are created again in the other database and deleted here. All members of that database will see them, history included.",
    brokenRefs:
      "References between moved and remaining entries stop working after the move (entries affected: {count}).",
  },
  kdbx: {
    title: "KDBX (KeePass)",
    field: "Field",
    import: {
      title: "Import a KDBX file",
      titleGroup: "Import a KDBX file into a group",
      intro: "Bring a KeePass or KeePassXC database over as a new database.",
      openDialog: "Import KDBX…",
      openGroupDialog: "Import into a group…",
      file: "KDBX file",
      password: "Password of the file",
      keyFile: "Key file (optional)",
      open: "Open",
      opening: "Opening the file…",
      slow: "The file asks for {size} MiB of memory for Argon2; opening may take a while.",
      version: "KDBX {version}",
      name: "Name of the new database",
      group: "Target group",
      start: "Import",
      progress: "{count} of {entries} objects written ({value} %)",
      failed: "The import was interrupted. Data already written stays.",
      cancelled: "The import was cancelled. Data already written stays.",
      resume: "Continue",
      deleteNew: "Delete the new database",
      done: "The import is complete.",
      openResult: "Open",
    },
    export: {
      title: "Export as KDBX",
      openDialog: "Export as KDBX…",
      warning:
        "The file contains every password of this database, protected only by the export password. Do not use your master password, and keep the file safe.",
      password: "Export password",
      confirm: "Repeat the export password",
      submit: "Export",
      working: "Creating and checking the file…",
      done: "“{name}” was created, checked and downloaded.",
      again: "Download again",
      substituteRoot:
        "The root group was missing; the file contains a stand-in root.",
      corrupt: "{count} corrupt objects were not exported.",
      removedCharacters: "{count} characters not allowed in XML were removed.",
      attachment_unreadable:
        "{where}: attachment “{name}” could not be loaded and is missing from the file.",
      attachment_too_large:
        "{where}: attachment “{name}” is larger than the server allows or exceeds 1 GiB for all attachments together and is missing from the file.",
      attachment_renamed:
        "{where}: attachment “{from}” is called “{to}” in the file.",
      loading: "Loading attachments: {count} of {entries}…",
      snapshots_skipped: "{where}: {count} unreadable earlier states skipped.",
      custom_icon_missing:
        "{where}: the custom icon is missing or damaged; default icon exported.",
      ssh_skipped: "{where}: invalid SSH access, not exported.",
    },
    report: {
      top: "top level",
      willImport: "{groups} groups and {entries} entries will be imported.",
      imported: "{groups} groups and {entries} entries were imported.",
      skippedBin:
        "Recycle bin of the file skipped: {groups} groups, {entries} entries.",
      newIds: "{count} objects without or with a repeated UUID got new IDs.",
      conflicts:
        "{count} objects got new IDs because they already existed in the target; references were updated.",
      extraRoots: "{count} further top-level groups are below the root.",
      descriptionTruncated: "The description of the database was shortened.",
      notes: "Notes",
      field_renamed: "{where}: field “{from}” is now called “{to}”.",
      fields_skipped: "{where}: more than 100 fields, skipped: {names}",
      entry_skipped: "{where}: larger than 1 MiB, skipped.",
      tags_truncated: "{where}: tags shortened to 128 characters.",
      history_trimmed: "{where}: {count} older states dropped.",
      group_truncated: "{where}: group too large, notes shortened.",
      sections_invalid:
        "{where}: sections unreadable in whole or in part, dropped.",
      ssh_key_imported:
        "{where}: SSH key taken over from KeeAgent.settings; both attachments are left out.",
      attachment_too_large:
        "{where}: attachment “{name}” is larger than the server allows and was skipped.",
      attachments_skipped:
        "{where}: more than 50 attachments, skipped: {names}",
      willUpload: "{count} attachments will be uploaded as well.",
      uploaded: "{count} attachments were uploaded.",
      custom_icon_unreadable:
        "{where}: the custom icon could not be read; default icon used.",
      custom_icon_unreadable_group:
        "{where}: the group's custom icon could not be read; default icon used.",
      willAddIcons: "{count} custom icons come along.",
      addedIcons: "{count} custom icons were taken over.",
      otp_kept:
        "{where}: OTP ({problem}) kept unchanged; this version shows no code for it.",
      otp_unconverted:
        "{where}: OTP data could not be converted, kept as fields: {names}",
      notTaken: "Not taken over",
      alwaysIgnored:
        "Always ignored: access times, usage counts, group settings and settings of the file.",
    },
    otpProblem: {
      hotp: "HOTP",
      steam: "Steam",
      not_otpauth: "unreadable",
      secret: "invalid secret",
      algorithm: "invalid algorithm",
      digits: "invalid number of digits",
      period: "invalid period",
    },
    ignored: {
      autoType: "Auto-Type ({count})",
      customData: "Extra data of programs ({count})",
      colors: "Colours ({count})",
      overrideUrl: "Override URL ({count})",
      qualityCheck: "Quality check turned off ({count})",
      groupSettings: "Group settings ({count})",
      deletedObjects: "List of deleted objects ({count})",
      publicCustomData: "Public header data ({count})",
    },
  },
  deleteDialog: {
    title: "Delete permanently",
    text: "{groups} groups and {entries} entries are deleted permanently. This cannot be undone.",
    emptyBin:
      "Everything in the recycle bin is deleted permanently. This cannot be undone.",
  },
  shortcuts: {
    title: "Keyboard shortcuts",
    search: "Search",
    clearSearch: "Clear search",
    area: "Switch area",
    newEntry: "New entry",
    edit: "Edit entry",
    delete: "Delete",
    rename: "Rename group",
    copyPassword: "Copy password",
    copyUsername: "Copy user name",
    copyUrl: "Copy URL",
    openUrl: "Open URL",
    copyTotp: "Copy TOTP code",
    moveUp: "Entry or section up",
    moveDown: "Entry or section down",
    lock: "Lock",
    help: "This overview",
    keys: {
      Enter: "Enter",
      Delete: "Del",
      Backspace: "Backspace",
      Escape: "Esc",
      F2: "F2",
      F6: "F6",
      ArrowUp: "↑",
      ArrowDown: "↓",
    },
  },
  clipboard: {
    copied: "Copied.",
    copiedClears: "Copied. Clears in {seconds} s.",
    cleared: "Clipboard cleared.",
    clearOnAction:
      "The browser does not allow clearing right now. The clipboard is cleared on your next click or key press here.",
    failed: "Copying was not possible.",
  },
  icons: {
    search: "Search icons",
    apply: "Apply",
    current: "{label}: {choice}",
    custom: "Custom icons",
    builtin: "Built-in icons",
    unnamed: "Unnamed",
    upload: "Upload image…",
    faviconUrl: "Website address for the favicon",
    faviconPlaceholder: "https://www.example.com",
    fetchFavicon: "Fetch favicon",
    faviconHint:
      "The server fetches the favicon and learns the website's address (scheme, host and port only).",
    working: "Processing the icon…",
  },
  notice: {
    entry_conflict:
      "Someone changed the same fields at the same time ({field}). Your version is in the history (conflict).",
    discarded:
      "Your change to “{field}” was discarded because it was changed on another device at the same time (discarded: {value}).",
    deleted_meanwhile:
      "The object was deleted on another device meanwhile; your change was discarded.",
    changed_meanwhile:
      "The object was changed on another device meanwhile and therefore not deleted. Please check and delete again.",
    exists: "An object with this ID already exists; nothing was created.",
  },
  deleteAccount: {
    title: "Delete account",
    intro:
      "The account is deleted for good. Databases that only you own are deleted with all data; you leave shared databases.",
    deleted: "These databases are deleted:",
    left: "You leave these databases:",
    none: "None.",
    email: "Your e-mail address, to confirm",
    password: "Master password",
    submit: "Delete account for good",
    done: "Your account was deleted.",
    rolesWarning:
      "A warning about the owner list is open for these databases, or the list cannot be loaded. As an owner you step down, signed, before the deletion; take the warning over there with “Understood” first, or wait until the list loads:",
  },
  account: {
    title: "Account",
    nav: "Account sections",
    password: "Master password",
    kdf: "Key derivation",
    recovery: "Recovery key",
    twoFactor: "Two-factor",
    sessions: "Sessions",
    settings: "Settings",
    about: "About KeeMan",
    contacts: "Contacts",
    confirm: "Have this device confirmed",
    delete: "Delete account",
  },
  password: {
    title: "Change master password",
    intro:
      "After the change all other sessions are logged out. Your data stays unchanged.",
    current: "Current master password",
    new: "New master password",
    confirm: "Repeat new master password",
    submit: "Change password",
    busy: "Changing password…",
    done: "The master password was changed.",
  },
  rules: {
    too_short: "At least 12 characters.",
    too_weak: "Too easy to guess. Make it longer or use several random words.",
    mismatch: "The repetition does not match.",
    unchanged: "The new password must differ from the old one.",
    malformed: "The password contains invalid characters.",
    outerSpace: "Note: the password starts or ends with a space.",
    loading: "Loading the rating…",
    unavailable: "The password rating could not be loaded.",
    strength: "Strength",
    score0: "very weak",
    score1: "weak",
    score2: "fair",
    score3: "strong",
    score4: "very strong",
  },
  kdf: {
    title: "Key derivation (KDF)",
    intro:
      "Higher values make guessing your master password more expensive, but also slow down unlocking on all devices.",
    current: "Current: {ops} passes, {mem} MiB",
    preset: "Preset",
    presetStandard: "Standard (3 / 64 MiB)",
    presetStrong: "Strong (4 / 128 MiB)",
    presetVeryStrong: "Very strong (4 / 256 MiB)",
    presetCustom: "Custom values",
    ops: "Passes (2–10)",
    mem: "Memory in MiB (19–1024)",
    warnHigh: "Above 256 MiB unlocking may fail on mobile devices.",
    confirmLower: "The values go down. I know that this lowers the security.",
    invalid: "Values outside the allowed range.",
    password: "Master password to confirm",
    submit: "Change parameters",
    busy: "Changing parameters…",
    done: "The parameters were changed.",
    weakerTitle: "Weaker key derivation",
    weakerText:
      "The key derivation is weaker than last time on this device ({old} → {new}). If you did not change it yourself, raise the values now.",
    raise: "Raise",
    understood: "Understood",
  },
  renew: {
    title: "Create a new recovery key",
    intro:
      "The old recovery key stays valid until you confirm the new one. After that only the new one works.",
    password: "Master password",
    start: "Create new recovery key",
    busy: "Preparing…",
    commit: "Activate new recovery key",
    committing: "Activating…",
    done: "The new recovery key is active.",
    reauth: "The confirmation expired. Please enter the master password again.",
  },
  twoFactor: {
    title: "Two-factor login",
    recommend:
      "You have no second factor yet. With TOTP or a passkey, a stolen master password alone is not enough to log in.",
    on: "on",
    off: "off",
    totp: "Authenticator app (TOTP)",
    totpIntro:
      "An app such as KeePassXC, Aegis or Google Authenticator creates a code every 30 seconds.",
    setup: "Set up TOTP",
    disable: "Turn off TOTP",
    passkeys: "Passkeys",
    passkeysIntro:
      "A passkey confirms the login with a fingerprint, face recognition, PIN or security key (at most 10).",
    addPasskey: "Add passkey",
    passkeyName: "Name of the passkey",
    passkeyDates: "created {date}, last used: {value}",
    never: "never",
    remove: "Remove",
    passkeyUnsupported: "This browser does not support passkeys.",
    codesTitle: "Backup codes",
    codesLeft: "Backup codes left",
    codesAbout:
      "Each backup code replaces the second factor once, in case you lose your device.",
    codesIntro:
      "Use these codes to log in when TOTP or the passkey is not available. Each code works once.",
    codesKeep:
      "Print them or write them down and keep them safe. They are shown only now.",
    codesSaved: "I have saved the codes",
    regenerate: "Create new backup codes",
    password: "Master password",
    continue: "Continue",
    confirmSetup: "Confirm with your master password to set up TOTP.",
    confirmDisable: "Confirm with your master password to turn off TOTP.",
    confirmCodes:
      "New backup codes replace all previous ones. Confirm with your master password.",
    confirmPasskey:
      "Name the passkey and confirm with your master password. Then the browser asks for the passkey.",
    confirmRemove:
      "Remove the passkey “{name}”? Confirm with your master password.",
    lastFactor:
      "This is your last second factor. The backup codes expire with it.",
    setupTitle: "Set up TOTP",
    setupIntro:
      "Scan the QR code with your authenticator app or type in the secret. Then confirm with the first code.",
    qrLabel: "QR code for the authenticator app",
    secretLabel: "Secret to type in:",
    codeLabel: "Code from the app (6 digits)",
    enable: "Turn on TOTP",
    totpEnabled: "TOTP is on.",
    totpDisabled: "TOTP is off.",
    passkeyAdded: "The passkey was added.",
    passkeyRemoved: "The passkey was removed.",
    leave:
      "The secret or the backup codes are shown only now. Really leave the page?",
  },
  sessions: {
    title: "Sessions",
    intro: "Devices on which your account is logged in.",
    current: "This device",
    created: "Logged in",
    lastSeen: "Last active",
    ip: "Network",
    unknownIp: "unknown",
    revoke: "Log out",
    revokeOthers: "Log out all others",
    empty: "No other sessions.",
  },
  settings: {
    clipboard: "Clear the clipboard after copying",
    clipboardOff: "never",
    clipboardAfter: "after seconds",
    clipboardSeconds: "Seconds",
    searchProtected: "Search protected fields",
    showTotpColumn: "Show the TOTP column in the entry list",
    urlSchemes: "Allowed URL schemes (comma-separated)",
    urlSchemesHint:
      "KeeMan opens these schemes, for example http, https, ssh, rdp. Never allowed: {names}.",
    urlSchemesInvalid:
      "Each scheme starts with a letter and contains only letters, digits and + . - ; none twice. Never allowed: {names}.",
    generatorHint:
      "You save the defaults of the password generator in the generator with “Save as default”.",
    title: "Settings",
    autoLock: "Lock automatically after inactivity (minutes)",
    freshness: "Period for confirming the state (days)",
    requireConfirmation: "New devices only after confirmation (strict mode)",
    requireConfirmationHint:
      "A device that is new or was not used for longer than the period then counts as confirmed only when another device of your account confirms it or you choose “Confirm the state”; attestations of other devices are not enough. Switching it off takes effect on each device only after it confirmed the account data itself.",
    requireConfirmationReliable:
      "The mode reliably protects new devices once each of your existing devices has loaded the setting (unlock each once) and 30 days have passed since.",
    strictHere: "On this device: strict",
    strictNotHere: "On this device: not strict",
    sessionsLink: "Your devices (sessions)",
    freshnessHint:
      "Within this period a device of your account must have confirmed the state, otherwise it stays read-only. A longer value applies on each device only after it confirmed it once.",
    stale:
      "No device of your account confirmed your account data in time. It is read-only until you confirm the state or have another device confirm it.",
    lockOnHidden: "Lock when the tab is hidden",
    lockOnHiddenOff: "never",
    lockOnHiddenNow: "immediately",
    lockOnHiddenAfter: "after minutes",
    lockOnHiddenMinutes: "Minutes",
    language: "Language",
    languageDevice: "Like device",
    saved: "Saved.",
    corrupt:
      "Your account data (settings, contacts) could not be read. It is read-only.",
    readOnly:
      "Your account data comes from a newer version and is read-only here.",
    reset: "Reset account data",
    resetConfirm: "Type “RESET” to reset. Settings and contacts will be lost.",
    resetWord: "RESET",
    device: "This device",
  },
  about: {
    thirdParty: "Third-party works",
    lucide: "Icons: Lucide, ISC licence, © 2026 Lucide Icons and Contributors.",
    eff: "Passphrases: “EFF Long Wordlist” by the Electronic Frontier Foundation, CC BY 3.0 US, without the four hyphenated words.",
    kdbx: "KDBX files: kdbxweb (© 2021 Antelle), fflate (© 2020 Arjun Barrett), xmldom (© 2019 Christopher J. Brody and others, © 2012–2017 jindw and others), hash-wasm (© 2020 Dani Biró), each under the MIT licence; kdbxweb modified.",
    jsqr: "QR codes: jsQR by Cosmo Wolfe and contributors, Apache License 2.0.",
    qrcode:
      "QR code display: QR Code Generator by Kazuhiko Arase, MIT License.",
    title: "About KeeMan",
    text: "KeeMan is free software under the GNU Affero General Public License v3.0 or later.",
    version: "Version {version} ({commit})",
  },
  contacts: {
    title: "Contacts",
    intro:
      "You share databases with verified contacts. Always compare fingerprints over a second channel, in person or on the phone.",
    ownFingerprint: "Your fingerprint",
    ownHint: "Give this fingerprint to people who verify you as a contact.",
    check: "Verify a contact",
    email: "E-mail address",
    checkSubmit: "Verify",
    empty: "No verified contacts yet.",
    verifiedAt: "Verified on {date}",
    conflict: "Conflict – verify again",
    outdated: "Outdated – compare once more",
    recheck: "Verify again",
    remove: "Remove",
    removeTitle: "Remove contact",
    removeText:
      "“{email}” then counts as unverified. Shared databases stay; before you share again, you compare the fingerprint again.",
    readOnly:
      "Your account data is read-only or corrupt; contacts cannot be changed right now.",
  },
  fingerprint: {
    title: "Compare fingerprints",
    intro: {
      invite:
        "Before you invite {email}, compare the fingerprints over a second channel (in person or on the phone).",
      accept:
        "Before you accept the invitation from {email}, compare the fingerprints over a second channel.",
      key: "{email} renewed the key of a shared database. Compare the fingerprints before you accept the new key.",
      rotation:
        "{email} receives the new key. Compare the fingerprints over a second channel first.",
      contact:
        "Compare the fingerprints with {email} over a second channel (in person or on the phone).",
    },
    own: "Your fingerprint",
    other: "Fingerprint of {email}",
    changed:
      "Warning: the key of this account has changed. Only confirm if you just compared the new fingerprint.",
    conflict:
      "Warning: this contact has contradicting data. Only confirm after comparing again.",
    outdated:
      "The keys of this account were extended. Compare the fingerprint once more.",
    unverifiable:
      "This account has no signing key yet. It is created as soon as the account signs in or unlocks again; then you can compare the fingerprints.",
    confirm: "They match",
    readOnly:
      "Your account data is read-only or corrupt; the confirmation cannot be saved.",
  },
  members: {
    title: "Members",
    me: "me",
    owner: "Owner",
    member: "Member",
    pending: "invited",
    status: {
      verified: "verified",
      unverified: "not verified",
      changed: "key changed",
      conflict: "conflict",
      outdated: "outdated – compare again",
    },
    signed: "signed",
    roleMismatch: "server names another role",
    inviteEmail: "E-mail address",
    inviteSubmit: "Invite",
    invited: "The invitation to {email} has been sent.",
    withdraw: "Withdraw",
    makeOwner: "Make owner",
    makeMember: "Make member",
    remove: "Remove",
    renewKey: "Renew key",
    leave: "Leave",
    leaveTitle: "Leave database",
    leaveText:
      "You lose access to “{name}”. An owner renews the key afterwards.",
    keyPending: "A new key for this database waits for your verification.",
    keyCheck: "Verify",
    keyStale: "A new key for this database waits until its state is confirmed.",
    stale:
      "Inviting, changing roles and renewing the key are blocked until the state of this database is confirmed.",
    keyMissing:
      "The current key of this database is missing. Ask an owner to renew the key.",
    keyInvalid:
      "The new key of this database is invalid and was not accepted. This may be an error or an attack on the server.",
    rotationRequired:
      "A member left. Renew the key so they can no longer read new changes.",
    loading: "Loading…",
    invitedCode:
      "Give the invited account your state code over a second channel so it can compare it:",
    leaveWarning:
      "A warning about the owner list of this database is open. As an owner you step down, signed, before leaving; for that you first take over the delivered owner list.",
    leaveUnderstood: "Understood, leave",
    leaveUnavailable:
      "The owner list could not be loaded. As an owner you can leave only once it loads, because you step down, signed, first.",
  },
  rotation: {
    title: "Renew key",
    loading: "Loading the whole database…",
    explain:
      "All entries are encrypted with a new key. Removed members can no longer read new or changed entries. What they have already seen stays with them – including the keys of attachments, which are not re-encrypted. So change important passwords.",
    recipients: "Who receives the new key",
    none: "Nobody but you has access.",
    remove: "Remove",
    discard: "Discard invitation",
    check: "Verify",
    corruptTitle: "Corrupt objects",
    corruptText:
      "These objects cannot be re-encrypted. They are discarded during the renewal.",
    corruptConfirm: "Discard corrupt objects",
    run: "Renew key",
    progress: "{done} of {total} objects re-encrypted",
    done: "The key has been renewed.",
    unverifiedLeft: "First verify or remove all marked accounts.",
  },
  invitation: {
    text: "{email} invites you to the database “{name}”.",
    unknownName: "(name unknown)",
    unknownSender: "An unknown account",
    accept: "Accept",
    decline: "Decline",
    keyText: "A new key for “{name}” from {email} waits for your verification.",
    keyRolesUnconfirmed:
      "A new key for “{name}” is waiting. First take over the signed owner list on the database page.",
    keyStale:
      "A new key for “{name}” waits until the state of this database is confirmed.",
    keyRolesInvalid:
      "A new key for “{name}” is waiting, but the owner list of this database is not checked. First look at the warning on the database page.",
    keyRolesUnavailable:
      "A new key for “{name}” waits until the owner list of this database can be loaded.",
    keyRejected:
      "The new key for “{name}” is not covered by the signed owner list and was not accepted. This may be an attack on the server.",
    keyCheck: "Verify",
    ownerTitle: "Sender is not a known owner",
    ownerText:
      "The new key for “{name}” comes from {email}. On this device, this account is not yet known as an owner of the database. Accept it only if it really is an owner (for example, recently promoted); otherwise a removed member might read new entries.",
    ownerAccept: "Accept",
    keyInvalid:
      "The new key for “{name}” is invalid and was not accepted. This may be an error or an attack on the server.",
    rotationRequired: "A member left “{name}”. Renew the key.",
    rotationAction: "Go to database",
  },
  confirmation: {
    title: "Have this device confirmed",
    intro:
      "Another unlocked device of your account passes its high-water marks on to this device. Afterwards it detects every older state the server delivers, also the one before a member was removed.",
    request: "Ask for confirmation",
    requestAgain: "Ask again",
    waiting:
      "Waiting for another device … Open KeeMan on another device of your account and confirm the request there.",
    expiresIn: "Valid for {time}",
    cancel: "Cancel",
    done: "Confirmed: {confirmed} of {vaults} database(s).",
    partly:
      "For the others the other device confirmed no state, as it has not confirmed them itself.",
    missing:
      "The other device knows {count} database(s) that the server does not deliver to this device.",
    incomingTitle: "Another device wants to take over your state",
    incomingDevice: "Device according to the server: {name} ({type})",
    incomingTime: "Requested at {time}, valid for {left}",
    incomingHint:
      "Confirm only if you just asked for a confirmation on that device yourself. If you do not know the device, someone logged in with your master password and your second factor.",
    incomingUnconfirmed:
      "This device has not confirmed {count} database(s) itself; for them it passes on floors only.",
    accept: "Confirm",
    decline: "That wasn't me",
    later: "Later",
    accepted: "Confirmed. The other device now takes over your state.",
    declined:
      "A device you do not know asked for a confirmation. Log out the marked session and change your master password.",
    changePassword: "Change master password",
    requesting: "Asked for a confirmation",
    client: {
      web: "browser",
      desktop: "desktop app",
      mobile: "mobile app",
      cli: "command line",
    },
  },
  freshness: {
    vaultSince:
      "No device of your account has confirmed the state of this database since {date}.",
    vaultNever:
      "No device of your account has confirmed the state of this database yet.",
    vaultReadOnly:
      "The server might deliver an older state. The database stays read-only until another device of your account confirms this one or you confirm the state.",
    bannerSince:
      "This device cannot confirm that the server delivers the current state: no device of your account has confirmed it since {date}.",
    bannerNever:
      "This device cannot confirm that the server delivers the current state: no device of your account has confirmed it yet.",
    bannerReadOnly:
      "The affected databases and account data stay read-only until another device of your account confirms this one or you confirm the state.",
    confirm: "Have another device confirm it …",
    ack: "Confirm the state",
    ackTitle: "Take the state as current",
    ackText:
      "Takes the delivered state as current. Have another device confirm it first; otherwise an older state from the server could count as current.",
    ackTextStrict:
      "In strict mode this also takes over the settings of the delivered account data, a switched-off strict mode included.",
    newDevice:
      "New device: have another device of your account confirm it, then it detects older states from the server at once.",
    later: "Later",
    tree: "State not confirmed",
  },
  codeInput: {
    digit: "Digit {n} of {of}",
  },
  qrInput: {
    file: "QR code from image",
    hint: "Choose an image file, drag it here or paste it with Ctrl+V.",
    reading: "Reading image…",
    noQr: "No QR code was found in the image.",
    badImage: "The image cannot be read.",
  },
  stateCode: {
    title: "State code",
    intro:
      "Compare this code with another member over a second channel, such as in person or by phone. If your codes match, the server shows you both the same owner list. The code is not secret.",
    qr: "State code as QR code",
    lastMatch:
      "Last compared with a match on {date} with {name} (version {version}).",
    lastMatchAnon: "Last compared with a match on {date} (version {version}).",
    changedSince: "The owner list has changed since; compare again.",
    never: "Not compared with another member yet.",
    check: "Check a member's code",
    compareTitle: "Check a state code",
    compareIntro:
      "Enter the state code the other member sees for this database, or read it as a QR code from an image.",
    input: "The member's state code",
    submit: "Check",
    partner: "Whose code is it?",
    partnerNone: "not stated",
    match: "The owner list matches.",
    behind:
      "The owner list matches up to version {version}. The member's device does not know the newest statement yet: let it check your code the other way round.",
    withheld:
      "The server does not deliver the older statement of this version. Let the member check your code the other way round.",
    otherVault: "This code belongs to another database.",
    otherVaultNamed: "This code belongs to the database “{name}”.",
    unavailable: "Without a checked owner list there is nothing to compare.",
    mismatch: "The codes of version {version} do not match.",
    missing:
      "The member knows a newer owner list (version {version}) that the server does not deliver to this device.",
    own: "Your code",
    entered: "Code entered",
    checkTypo:
      "Check character by character whether you mistyped and whether you compare the same database. If both are right, the server shows you different states: the database then becomes read-only until you have sorted it out.",
    confirm: "Matches as entered",
    correct: "Correct",
    unsaved:
      "The contradiction applies on this device. It is stored in your account data as soon as that can be written again.",
    none: "This database has no signed owner list yet, so there is no state code.",
    unanchored: "Take over the signed owner list of this database first.",
    unsupported: "This server keeps no signed owner lists.",
    warning:
      "While the warning about the owner list is open, there is no state code.",
    listUnavailable:
      "The owner list could not be loaded, so there is no state code right now.",
  },
  invitationDialog: {
    title: "Accept invitation",
    loading: "Loading…",
    owners: "Owners according to the invitation",
    verified: "verified",
    unverified: "the server's information, not verified",
    keysDiffer: "The server names other keys",
    sender: "sender",
    code: "Your state code after accepting",
    advice:
      "Compare it with a member other than the inviter before you accept. A former owner could invite you into an old state together with the server.",
    check: "Check a member's code",
    noChain: "This database has no signed owner list yet.",
    rejected:
      "The invitation cannot be checked: it does not open with the sender's key, or it does not fit the signed owner list. Do not accept it; this may be an attack on the server.",
    contradicted:
      "A member has a different state code. Do not accept the invitation before you have sorted that out.",
    senderNotOwner:
      "The sender is no owner of the owner list the invitation names. Genuine invitations always are; do not accept this one.",
    changed: "The owner list has changed meanwhile. Check the new state.",
    accept: "Accept",
    decline: "Decline",
    formerConflict:
      "The owner list of this invitation contradicts what your account knew of this database before. That may be a restore of the server from a backup, but also a former owner inviting you into an old state together with the server. Compare the state code with a member other than the inviter.",
    acceptAnyway: "Accept anyway",
    acceptAnywayTitle: "Accept anyway?",
    acceptAnywayText:
      "The owner list of this invitation replaces what your account knew of this database before. Do that only once another member has confirmed the state code.",
  },
  banner: {
    clockSkew: "The clock of this device is off; TOTP codes are corrected.",
    recoveryKey:
      "Your recovery key is not confirmed yet. Create a new one so you can recover your account in an emergency.",
    recoveryKeyAction: "Create new recovery key",
    kdfBelowDefault: "Your key derivation is below the current standard.",
    kdfAction: "Raise values",
    userDataCorrupt:
      "Your account data could not be read; settings are read-only.",
    userDataRollback:
      "The server delivered older account data than last seen on this device. The settings are read-only until you confirm.",
    marksLimited:
      "This browser cannot store the counters of the rollback detection. The detection is limited.",
    preload: "A new version is available.",
    recovered: "Your account is recovered. All other sessions were signed out.",
    backupCodesLeft:
      "You logged in with a backup code. {count} backup codes are left.",
    backupCodesNone:
      "You used your last backup code. Create new ones so you can log in in an emergency.",
    backupCodesAction: "Create new backup codes",
    logoutFailed:
      "Logging out at the server failed. The session is removed on this device but still active on the server.",
  },
  error: {
    errorId: "Error ID: {id}",
    network: "No connection to the server.",
    server: "The server reported an error. Please try again later.",
    bad_response: "The server answered unexpectedly.",
    rate_limited: "Too many attempts. Please try again in {seconds} s.",
    invalid_credentials: "E-mail address or master password is wrong.",
    session_invalid: "The session has expired. Please log in again.",
    reauth_required: "The confirmation expired. Please try again.",
    forbidden: "This action is not allowed.",
    registration_closed: "Registration is closed.",
    invite_invalid: "The invitation code is invalid, expired or already used.",
    account_disabled:
      "This account is disabled. Please contact the administrators.",
    email_taken: "There already is an account for this e-mail address.",
    already_registered: "This account already exists.",
    kdf_params_invalid: "The key derivation parameters are invalid.",
    conflict: "The data was changed on another device at the same time.",
    validation_failed: "The input is invalid.",
    not_found: "Not found.",
    request_timeout: "The request took too long.",
    payload_too_large: "The data is too large.",
    internal_error: "The server reported an error.",
    wrong_password: "The master password is wrong.",
    wrong_password_manipulated:
      "The master password is wrong – or the server delivered manipulated parameters (weaker than last time on this device).",
    invalid_second_factor: "The code or passkey was not accepted.",
    challenge_invalid:
      "The login has expired or there were too many failed attempts. Please start again.",
    challenge_expired: "The time has run out. Please start again.",
    two_factor_state_invalid:
      "This does not match the current state of the two-factor login. Please reload the page.",
    recovery_invalid: "E-mail address or recovery key is wrong.",
    recovery_key_malformed:
      "The recovery key is not correct. Please check every group.",
    webauthn_cancelled: "Cancelled.",
    webauthn_exists: "This passkey is already registered.",
    webauthn_unsupported: "This browser does not support passkeys.",
    webauthn_failed: "The passkey could not be used.",
    integrity: "The server delivered data that does not fit together.",
    kdf_invalid: "The server delivered invalid key derivation parameters.",
    user_data_corrupt: "The account data is damaged and cannot be changed.",
    user_data_read_only: "The account data is read-only.",
    conflict_unresolved:
      "The settings could not be saved because of simultaneous changes.",
    locked: "Please unlock first.",
    password_malformed: "The password contains invalid characters.",
    crypto: "An encryption error occurred.",
    config: "The configuration is invalid.",
    unexpected: "An unexpected error occurred.",
    sole_owner_of_shared_vault:
      "You are the only owner of a shared database. Make someone else an owner first.",
    stale_key_version: "The key of the database was renewed. Please reload.",
    idempotency_key_reused: "The request was repeated with changes.",
    kdbx_not_kdbx: "This is not a KDBX file.",
    kdbx_unsupported_version:
      "This KDBX version is not supported (only KDBX 3 and 4).",
    kdbx_unsupported_cipher:
      "The encryption of this file (e.g. Twofish) is not supported. In KeePassXC, switch to AES-256 or ChaCha20 under Database Settings.",
    kdbx_unsupported_kdf:
      "The key derivation of this file is not supported (only Argon2 1.3 and AES-KDF).",
    kdbx_kdf_limits:
      "The file asks for more than 1 GiB of memory for Argon2; that is not supported.",
    kdbx_wrong_key: "The password or key file is wrong.",
    kdbx_corrupt: "The file is damaged.",
    kdbx_too_large: "The file is larger than 128 MiB.",
    kdbx_no_credentials: "Please give a password or a key file.",
    kdbx_cancelled: "Cancelled.",
    kdbx_failed:
      "The file could not be processed (not enough memory or an unexpected error).",
    kdbx_selfcheck:
      "The created file does not match the database; nothing is offered.",
    sync_network: "No connection to the server. Your change is not saved yet.",
    sync_conflict_unresolved:
      "The change could not be saved because of simultaneous changes. Please try again.",
    sync_read_only: "This is read-only.",
    sync_stale_key: "The key of the database was renewed. Please reload.",
    sync_not_found: "Not there (any more).",
    sync_invalid_name: "The name must have 1 to 256 characters.",
    sync_invalid_target: "This cannot be moved there.",
    sync_wrong_password: "The master password is wrong.",
    sync_locked: "Please unlock first.",
    sync_invalid_entry: "Please check the marked details.",
    sync_too_large: "This is too large to save.",
    sync_move_incomplete:
      "Copied, but the originals could not be deleted. Please check and delete them there again.",
    sync_attachment_too_large: "The file is larger than the server allows.",
    sync_attachment_corrupt:
      "The attachment is damaged and cannot be decrypted.",
    sync_attachment_missing: "The attachment is no longer on the server.",
    sync_cancelled: "Cancelled.",
    attachment_too_large: "The file is larger than the server allows.",
    attachment_incomplete:
      "The upload is incomplete. Please add the file again.",
    quota_exceeded:
      "The storage is used up (quota of the database owner). Deleting data frees space again.",
    contacts_self: "That is your own account.",
    already_member: "This account is already a member or invited.",
    user_not_found: "There is no account with this e-mail address.",
    last_owner:
      "The database needs at least one owner. Appoint another owner first; as the only member, delete the database instead.",
    key_version_mismatch:
      "The key of the database was renewed meanwhile. Please try again.",
    use_rotate:
      "Active members are removed with “Remove”, which renews the key.",
    rotation_invalid: "The key renewal expired. Please try again.",
    rotation_in_progress:
      "An owner is renewing the key of this database and removes your account. Changes are no longer possible.",
    rotation_incomplete: "The members changed. Please review again.",
    sync_unverified:
      "This account is not a verified contact. Compare the fingerprints first.",
    sync_unverifiable:
      "This account has no signing key yet and cannot be verified yet. It is created as soon as the account signs in or unlocks again.",
    sync_roles_invalid:
      "The owner list of this database is not checked. First look at the warning on the database page.",
    sync_roles_unconfirmed:
      "First take over the signed owner list of this database.",
    sync_roles_rejected:
      "The signed owner list does not cover this key. It was not accepted; this may be an attack on the server.",
    sync_owners_unverified:
      "First compare the fingerprints of the other owners.",
    roles_conflict:
      "Another owner changed the owner list at the same time. Please try again.",
    owner_must_demote:
      "As an owner you step down yourself before leaving. That is not possible right now because the owner list of this database is not checked.",
    signing_key_missing:
      "This account has no signing key yet. It must sign in or unlock again first.",
    roles_required:
      "The owner list of this database must be signed along. Reload the page and try again.",
    sync_stale:
      "No device of your account confirmed the state of this database in time. Have another device confirm this one or confirm the state first.",
    sync_confirmation_unsupported:
      "This server does not support confirmations by another device.",
    sync_confirmation_invalid:
      "The answer could not be verified. The device stays unconfirmed; ask for a confirmation again.",
    sync_confirmation_missing:
      "The request is no longer open: declined or expired.",
    sync_confirmation_answered: "Another device has already confirmed.",
    sync_confirmation_expired:
      "The request expired without a device confirming it.",
    sync_confirmation_too_large:
      "This device knows too many databases for one confirmation.",
    sync_state_code_invalid:
      "This is no valid state code: the version, such as v7, and 26 characters from A to Z and 2 to 7.",
    sync_state_mismatch:
      "A member has a different state code for this database. Sort that out first.",
    sync_roles_changed:
      "The owner list has changed meanwhile. Check the new state.",
    sync_sender_not_owner:
      "The sender is no owner of the owner list the invitation names.",
    sync_roles_warning_open:
      "A warning about the owner list of a database is open. Take it over with “Understood” first.",
    sync_former_conflict:
      "The owner list of this invitation contradicts what your account knew of this database before. Accept it only with “Accept anyway”.",
    sync_roles_unavailable:
      "The owner list of a database could not be loaded. Try again once the connection to the server works.",
    sync_unknown_owner:
      "The sender is not known as an owner on this device. Confirm the new key first.",
    sync_self: "You cannot invite yourself.",
    sync_key_box_invalid:
      "The key could not be opened or checked and was not accepted. This may be an error or an attack on the server.",
    sync_rotation_conflict:
      "The database or its members changed during the renewal. Please review again.",
    sync_rotation_in_progress:
      "An owner is renewing the key of this database and removes your account. The change was not saved.",
    sync_corrupt_objects:
      "Corrupt objects prevent this step. A key renewal can discard them.",
    sync_invalid_icon: "The image is not a valid icon.",
    sync_invalid_url: "Please enter an http or https address.",
    icon_too_large:
      "The image is too large (at most 5 MiB and 4096 pixels per side).",
    icon_unreadable: "The image cannot be read.",
    url_not_allowed:
      "This address is not allowed: only http and https, port 80 or 443, no user details and no internal addresses.",
    favicon_not_found: "No icon was found for this website.",
    feature_disabled: "This feature is switched off on the server.",
    sync_rollback_open:
      "First acknowledge the warning about older data at this database.",
    sync_manifest_mismatch:
      "First acknowledge the warning that the server is withholding data of this database.",
    too_many_attachments: "At most 50 attachments per entry.",
  },
};

export default en;
