/**
 * English message catalog (default locale).
 * Structured as a flat, typed dictionary so additional locales (e.g. ko.ts) can be added cleanly.
 */
export const en = {
  brandName: 'Scripta',
  slogan: 'Your words, your keys.',
  tagline:
    'Open-source, URL-based, privacy-first text sharing and notes. No accounts. Encrypted by default. No tracking.',
  nav: {
    newNote: 'New Note',
    about: 'About',
    security: 'Security',
    privacy: 'Privacy',
    terms: 'Terms',
    report: 'Report Abuse',
    skipToContent: 'Skip to main content',
  },
  theme: {
    label: 'Theme',
    light: 'Light',
    dark: 'Dark',
    system: 'System',
  },
  home: {
    newRandomBtn: 'Create Private Note (Random URL)',
    customUrlLabel: 'Or open / create a custom URL',
    customUrlPlaceholder: 'e.g. my-note or python-code',
    openOrCreateBtn: 'Go',
    openNoteHint: 'Visiting a URL never creates a note until you click Save.',
    modesTitle: 'Three Transparent Encryption Modes',
    keyModeTitle: 'Key Mode (Default · End-to-End Encrypted)',
    keyModeDesc:
      'Your browser generates a random 256-bit key and encrypts locally with AES-256-GCM. The key lives only in the URL fragment (#key=...) and is never sent to the server.',
    passwordModeTitle: 'Password Mode (End-to-End Encrypted)',
    passwordModeDesc:
      'Your browser derives a 256-bit key using Argon2id (64 MiB, 3 iterations) and encrypts locally. Lost passwords cannot be recovered.',
    publicModeTitle: 'Public Mode (Server-Encrypted at Rest · Not E2EE)',
    publicModeDesc:
      'Readable by anyone with the URL. The server encrypts with AES-256-GCM before storing in PostgreSQL, protecting against database leaks—not end-to-end encrypted.',
  },
  modes: {
    key: 'End-to-End Encrypted (Random Key)',
    password: 'End-to-End Encrypted (Password)',
    public: 'Public — Server Encrypted at Rest (Not E2EE)',
  },
  expiration: {
    '1h': '1 hour',
    '1d': '1 day',
    '7d': '7 days',
    '30d': '30 days (default)',
    '90d': '90 days',
    '180d': '180 days',
  },
  formats: {
    plain: 'Plain Text',
    markdown: 'Markdown (GFM)',
    code: 'Source Code',
  },
  editor: {
    createHeading: 'Create Note',
    editHeading: 'Edit Note',
    titleLabel: 'Title (optional, encrypted with note)',
    titlePlaceholder: 'Untitled note',
    formatLabel: 'Format',
    languageLabel: 'Language',
    encryptionLabel: 'Encryption Mode',
    expirationLabel: 'Expires After',
    keepExpiration: 'Keep current expiration',
    passwordLabel: 'Encryption Password',
    passwordConfirmLabel: 'Confirm Password',
    passwordWarning:
      'Lost passwords cannot be recovered. Weak or short passwords are vulnerable to offline brute-force attacks if ciphertext is obtained.',
    publicWarning:
      'Public notes are readable by anyone with the URL. They are encrypted at rest on the server, NOT end-to-end encrypted.',
    keyInfo:
      'A random 256-bit key will be generated in your browser and placed in the URL fragment (#key=...). It is never sent to the server.',
    saveBtn: 'Save Note',
    savingBtn: 'Encrypting & Saving…',
    copyBtn: 'Copy Text',
    downloadBtn: 'Download',
    cancelBtn: 'Cancel',
    unsavedPrompt: 'You have unsaved changes. Are you sure you want to leave?',
  },
  share: {
    heading: 'Save Your Links Now',
    subtitle:
      'For your privacy, encryption keys and management tokens are kept in memory only and removed from your browser address bar.',
    readLinkLabel: 'Read-Only Share Link',
    readLinkHint: 'Safe to share with recipients who should read this note.',
    manageLinkLabel: 'PRIVATE Management Link (Do Not Share!)',
    manageLinkWarning:
      'Anyone with this link can edit, change expiration, rotate ownership, or permanently delete this note. Keep it private.',
    copyReadBtn: 'Copy Read Link',
    copyManageBtn: 'Copy Management Link',
    revealManageBtn: 'Reveal',
    hideManageBtn: 'Hide',
    copied: 'Copied!',
  },
  unlock: {
    keyHeading: 'Decryption Key Required',
    keyDesc:
      'This note is end-to-end encrypted with a 256-bit key. Enter the Base64URL decryption key (from the #key=... fragment) to unlock it locally in your browser.',
    keyLabel: 'Decryption Key',
    keyPlaceholder: 'Paste 43-character Base64URL key',
    passwordHeading: 'Password Required',
    passwordDesc:
      'This note is end-to-end encrypted with Argon2id + AES-256-GCM. Enter the password to decrypt locally. Scripta cannot recover lost passwords.',
    passwordLabel: 'Password',
    unlockBtn: 'Decrypt Locally',
    unlockingBtn: 'Deriving key & decrypting…',
    ownerManageToggle: 'Are you the owner? Enter Management Token to delete or manage',
    manageTokenLabel: 'Management Token',
    applyManageBtn: 'Unlock Management Controls',
  },
  manage: {
    heading: 'Manage Note',
    editBtn: 'Edit Content / Change Encryption',
    expirationLabel: 'Update Expiration',
    updateExpirationBtn: 'Update Expiration',
    rotateHeading: 'Rotate Management Token',
    rotateDesc:
      'Generates a new 256-bit management token in your browser and immediately invalidates the old management link.',
    rotateBtn: 'Rotate Token',
    deleteHeading: 'Delete Note Permanently',
    deleteDesc:
      'Immediately removes the note from storage and locks this URL from reuse during the cooldown period.',
    deleteBtn: 'Delete Permanently',
    deleteConfirm: 'Permanently delete this note? This action cannot be undone.',
  },
} as const;

export type Messages = typeof en;
