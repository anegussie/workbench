# iPhone Email App - Build Plan

## Summary
A practical plan for building a native iOS email client using Swift, SwiftUI, and the native MailCore/Mailbox APIs. The goal is a reliable, secure, and performant app that supports IMAP/SMTP accounts with offline capability.

## Tech Stack
- **Language**: Swift 5.9+
- **UI**: SwiftUI with UIKit view integration where needed
- **Networking**: URLSession, AsyncSequence, and Mailbox/CoreMail APIs
- **Persistence**: Core Data or SwiftData for offline caching
- **Push**: APNs (via account push tokens) and polling fallback
- **Security**: Keychain, Certificate Pinning, TLS 1.2+
- **Build Tool**: Xcode, Swift Package Manager

## Core Features
- Multi-account management (IMAP/SMTP, optional Exchange/EAS)
- Inbox, Sent, Drafts, Archives, Trash
- Send, reply, forward with attachment support
- Search with local and remote indexes
- Notifications and push updates
- Offline reading with background sync
- Filters, labels, and snooze

## Data Model
- **Account**: id, type, server settings, credentials, sync state
- **Mailbox**: id, account_id, folder type (inbox/sent/etc.), unread count
- **Message**: id, mailbox_id, subject, from, to, cc, bcc, body, body_html, attachments, sent_at, received_at, flags
- **Attachment**: id, message_id, name, content_type, data
- **Identity**: id, name, email, address book references

## Networking/Account Sync
- IMAP: IDLE commands with TLS; sync folders on foreground and background
- SMTP for outgoing, with message queueing
- Delta sync: FETCH with SEEN/UNSEEN state tracking
- Rate limiting and retry with exponential backoff
- APNs token registration with per-device notification preferences
- Background app refresh + push notifications to minimize wake cycles

## Security
- Store credentials in Keychain (Secure Enclave backed on modern devices)
- TLS certificate pinning for sensitive domains
- App Transport Security enforcement
- Optional two-factor authentication support
- Sandbox all file access; no sensitive data in memory longer than needed

## UX Flows
1. **Onboarding**: Sign up / Sign in with IMAP credentials, folder selection, notification prefs
2. **Inbox**: Pull to refresh, swipe actions, long-press for context menu
3. **Compose**: Compose/edit with attachments, autosave drafts
4. **Message detail**: Read in a new view, mark read/unread, archive, delete
5. **Settings**: Account management, sync controls, push vs. poll toggle

## MVP Milestones
1. Account setup + IMAP inbox list + single message read
2. Send email + attachments + compose flow
3. Local draft and sent folders, offline cache
4. Search, labels, multi-folder sync
5. Push notifications, background sync, performance tuning
6. Beta release, crash reporting, analytics

## Risks
- IMAP protocol edge cases (folder structure, large messages)
- Push latency and offline consistency
- App Store review complexity for email credentials
- Memory pressure on large mailboxes
- Performance on low-end devices with many accounts

## Open Questions
- Which mailbox provider to prioritize (Gmail, Outlook, custom IMAP)
- Support for local attachments vs. remote-only (e.g., Dropbox links)
- Whether to bundle webmail fallback for unsupported providers
- Whether to add EAS (Exchange ActiveSync) or stick to IMAP for MVP
- How to handle multi-user accounts on the same device
