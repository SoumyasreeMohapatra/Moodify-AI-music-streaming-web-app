# Musicfy Firestore Security Spec (Phase 0)

## Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}` and its subcollections (`/playlists`, `/library`, `/history`) may only be read, queried, created, updated, or deleted by the authenticated, email-verified user whose `request.auth.uid == userId`.
2. **Identity Integrity**: `uid` / `ownerId` inside incoming payloads must match `request.auth.uid` and `userId` path parameter and is immutable after creation.
3. **Strict Temporal Integrity**: `createdAt`, `updatedAt`, and `playedAt` must equal `request.time` on creation, and `createdAt` is immutable on update while `updatedAt == request.time`.
4. **Bounded Volumetrics**: Every string field has strict `.size()` caps, document IDs match `^[a-zA-Z0-9_\-]+$`, playlist `tracks` is capped at `<= 100`, and liked `tracks` is capped at `<= 200`.
5. **No Ghost Fields**: Every create enforces `hasAll` + `hasOnly` and every update enforces `affectedKeys().hasOnly(...)`.

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/u1/playlists/p1`.
2. Signed-in user with `email_verified: false` attempting write to `/users/u1`.
3. Signed-in user `u2` attempting `get` or `list` on `/users/u1/history`.
4. Signed-in user `u1` creating `/users/u1/playlists/p1` with `ownerId: "u2"`.
5. Signed-in user `u1` creating `/users/u1` with extra ghost field `isAdmin: true`.
6. Signed-in user `u1` creating playlist with invalid document ID `../../admin`.
7. Signed-in user `u1` creating playlist with `name` > 120 chars or empty string.
8. Signed-in user `u1` creating playlist with client-spoofed `createdAt` != `request.time`.
9. Signed-in user `u1` updating playlist and mutating `ownerId` or `createdAt`.
10. Signed-in user `u1` updating playlist with > 100 tracks or non-map first element.
11. Signed-in user `u1` creating liked doc at `/users/u1/library/other` instead of `liked`.
12. Signed-in user `u1` writing to an unknown path `/playlists/p1`.
