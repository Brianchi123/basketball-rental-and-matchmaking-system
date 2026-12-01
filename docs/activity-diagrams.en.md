# Activity Diagrams — Court Basketball Rental & Group Play System

Based on spec.md §4 (business rules), §5 (functional requirements) and §9 (scheduler). Each action node is colored by who performs it:

| Color | Actor |
|---|---|
| Blue | Member (phone) |
| Grey | System (server / services) |
| Orange | Kiosk locker screen |
| Green | Scheduler (`runScheduledTasks`) |
| Red | Admin |

The small dot is the start, a large dot is an end, and diamonds are decisions.

Zoomable viewer for presenting: [Court Ball System Diagrams](https://claude.ai/artifact/Y8weVBEF6FuZ7PAuApYCne#act-1) (source `docs/erd-viewer.html`).

| # | Flow | Requirements | Images |
|---|---|---|---|
| 1 | Scan and borrow | FR-3, FR-4 | [PNG](activity-en-1-borrow.png) / [SVG](activity-en-1-borrow.svg) |
| 2 | Return and pay | FR-5, §4.4, §4.5 | [PNG](activity-en-2-return-pay.png) / [SVG](activity-en-2-return-pay.svg) |
| 3 | Join a group and waitlist | FR-7.5, 7.6, 7.8, 7.10 | [PNG](activity-en-3-group-join.png) / [SVG](activity-en-3-group-join.svg) |
| 4 | Leave a group and auto-promote | FR-7.5, 7.6, 7.7, FR-8.5 | [PNG](activity-en-4-group-leave.png) / [SVG](activity-en-4-group-leave.svg) |
| 5 | Ball reservation | FR-8 | [PNG](activity-en-5-reservation.png) / [SVG](activity-en-5-reservation.svg) |
| 6 | Overdue and lost | FR-6 | [PNG](activity-en-6-overdue-lost.png) / [SVG](activity-en-6-overdue-lost.svg) |
| 7 | Damage verdict | FR-12.3, §4.4 | [PNG](activity-en-7-damage.png) / [SVG](activity-en-7-damage.svg) |

## 1. Scan and borrow

```mermaid
flowchart TD
    S(( )):::start --> K1["Show a dynamic QR code and 6-digit<br/>short code, refreshed every 30 s (valid 60 s)"]:::kiosk
    K1 --> U1["Scan the QR code<br/>or enter the short code on /scan"]:::user
    U1 --> D1{"Token valid<br/>and unused?"}
    D1 -- No --> X1["Show 'QR code expired,<br/>please scan again'"]:::sys --> U1
    D1 -- Yes --> D2{"Logged in?"}
    D2 -- No --> U2["Log in"]:::user --> D1
    D2 -- Yes --> D3{"Has an active borrow<br/>at this court?"}
    D3 -- Yes --> R1["Go to the return flow (diagram 2)"]:::sys --> E1((( ))):::finish
    D3 -- No --> D4{"Has an active borrow<br/>at another court?"}
    D4 -- Yes --> X2["Show 'Please return it at Cxx'"]:::sys --> E2((( ))):::finish
    D4 -- No --> D5{"Member's group has an active<br/>reservation at this court?"}
    D5 -- Yes --> R2["Go to the reservation pickup flow (diagram 5)"]:::sys --> E3((( ))):::finish
    D5 -- No --> D6{"No unpaid balance?"}
    D6 -- No --> X3["Show why borrowing is blocked"]:::sys
    D6 -- Yes --> D7{"Credit score ≥ 60?"}
    D7 -- No --> X3
    D7 -- Yes --> D8{"Available balls ＞ 0?"}
    D8 -- No --> X3
    X3 --> E4((( ))):::finish
    D8 -- Yes --> S1["Show confirmation: rate, 3-hour limit,<br/>due time, return to this court"]:::sys
    S1 --> U3["Tap 'Confirm borrow'"]:::user
    U3 --> S2["Transaction: assign an AVAILABLE ball,<br/>create Borrow(ACTIVE), ball → BORROWED,<br/>mark token used"]:::sys
    S2 --> K2["Show 'Slot N is open, take the ball';<br/>new QR after 10 s"]:::kiosk
    K2 --> U4["Take the ball"]:::user
    U4 --> D9{"Problem with the ball found<br/>within 5 min of pickup?"}
    D9 -- No --> E5((( ))):::finish
    D9 -- Yes --> U5["Report the problem:<br/>leak / broken / other + description"]:::user
    U5 --> S3["Borrow → CANCELLED_PROBLEM (fee 0),<br/>ball → PENDING_INSPECTION,<br/>create DamageReport(PRE_BORROW) naming the previous borrower"]:::sys
    S3 --> D10{"Borrow another ball?"}
    D10 -- Yes --> S2
    D10 -- No --> E6((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef user fill:#dbeafe,stroke:#2563eb,color:#0b1b3a
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
    classDef kiosk fill:#ffedd5,stroke:#ea580c,color:#3b1a05
```

## 2. Return and pay

```mermaid
flowchart TD
    S(( )):::start --> U1["Scan the kiosk at the pickup court<br/>(system detects a return)"]:::user
    U1 --> U2["Choose the ball's condition"]:::user
    U2 --> D1{"Condition normal?"}
    D1 -- Yes --> S1["Ball → AVAILABLE"]:::sys
    D1 -- No --> U3["Describe the damage (required)"]:::user
    U3 --> S2["Ball → PENDING_INSPECTION,<br/>create DamageReport(RETURN)"]:::sys
    S1 --> S3["Borrow records returnedAt,<br/>status → RETURNED"]:::sys
    S2 --> S3
    S3 --> K1["Show 'Slot N is open, put the ball in'"]:::kiosk
    K1 --> S4["Calculate fee:<br/>max(1, ⌈minutes / 30⌉) × rate"]:::sys
    S4 --> D2{"Overdue?"}
    D2 -- Yes --> S5["Credit −5 per 30 min overdue,<br/>capped at −30"]:::sys
    D2 -- No --> D3{"Condition normal?"}
    D3 -- Yes --> S6["Credit +2, points +3"]:::sys
    D3 -- No --> S7["Create Payment(PENDING)"]:::sys
    S5 --> S7
    S6 --> S7
    S7 --> D4{"Amount due = 0?"}
    D4 -- Yes --> E1((( ))):::finish
    D4 -- No --> U4["Payment page: choose LINE Pay or EasyCard,<br/>optionally apply one coupon"]:::user
    U4 --> U5["Tap 'Simulate success' or 'Simulate failure'"]:::user
    U5 --> D5{"Payment succeeded?"}
    D5 -- Yes --> S8["Payment → PAID, coupon marked used,<br/>notify success"]:::sys --> E2((( ))):::finish
    D5 -- No --> S9["Payment → FAILED and added to unpaid balance<br/>(no borrowing until paid), notify failure"]:::sys
    S9 --> U6["Pay again later from the profile page"]:::user --> U4

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef user fill:#dbeafe,stroke:#2563eb,color:#0b1b3a
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
    classDef kiosk fill:#ffedd5,stroke:#ea580c,color:#3b1a05
```

## 3. Join a group and waitlist

```mermaid
flowchart TD
    S(( )):::start --> U1["Tap 'Join' on the group page"]:::user
    U1 --> D1{"Not started, cancelled or ended?"}
    D1 -- No --> X1["Show why joining is blocked"]:::sys
    D1 -- Yes --> D2{"No other group at an<br/>overlapping time?"}
    D2 -- No --> X1
    X1 --> E1((( ))):::finish
    D2 -- Yes --> D3{"Members ＜ max players?"}
    D3 -- Yes --> S1["Transaction: become a member (JOINED),<br/>notify organizer"]:::sys
    S1 --> D4{"Members ≥ min players?"}
    D4 -- Yes --> S2["Status → FULL;<br/>notify all members the first time"]:::sys --> E2((( ))):::finish
    D4 -- No --> E3((( ))):::finish
    D3 -- No, full --> S3["Show 'This group is full, but the court is public,<br/>come and wait courtside' plus up to 3 groups<br/>starting within 2 hours"]:::sys
    S3 --> D5{"Join the courtside waitlist?"}
    D5 -- No --> U2["Look at other groups"]:::user --> E4((( ))):::finish
    D5 -- Yes --> D6{"Waitlist ＜ 10?"}
    D6 -- No --> X1
    D6 -- Yes --> S4["Add to waitlist (WAITLISTED),<br/>ordered by time"]:::sys
    S4 --> D7{"Send a join request?<br/>(once per group)"}
    D7 -- No --> W1["Wait for promotion (diagram 4)"]:::sys --> E5((( ))):::finish
    D7 -- Yes --> U3["Write a note (≤ 50 chars) and send"]:::user
    U3 --> S5["Notify the organizer"]:::sys
    S5 --> D8{"Organizer replies<br/>before start?"}
    D8 -- No --> S6["Request expires at start time<br/>or when the group is cancelled or ends"]:::sys --> W1
    D8 -- Yes --> D9{"Organizer's choice"}
    D9 -- Decline --> S7["Stay on the waitlist,<br/>notify requester"]:::sys --> W1
    D9 -- Let them in --> D10{"Extra slots used ＜ 5<br/>and max players ＜ 20?"}
    D10 -- No --> X2["Button disabled"]:::sys --> D9
    D10 -- Yes --> S8["Max players +1, requester becomes a member<br/>regardless of waitlist order, notify requester"]:::sys --> E6((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef user fill:#dbeafe,stroke:#2563eb,color:#0b1b3a
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
```

## 4. Leave a group and auto-promote

```mermaid
flowchart TD
    S(( )):::start --> U1["Tap 'Leave' on the group page<br/>before start time"]:::user
    U1 --> D1{"≤ 2 hours before start?"}
    D1 -- Yes --> S1["Late-withdrawal count +1<br/>(no credit penalty)"]:::sys
    D1 -- No --> D2{"Leaver is the organizer?"}
    S1 --> D2
    D2 -- Yes --> D3{"Other members left?"}
    D3 -- No --> S2["Group → CANCELLED,<br/>release active reservation, notify everyone"]:::sys --> E1((( ))):::finish
    D3 -- Yes --> S3["Earliest-joined member<br/>becomes organizer"]:::sys
    D2 -- No --> S4["Transaction: member status → LEFT,<br/>notify organizer"]:::sys
    S3 --> S4
    S4 --> D4{"Leaver created the<br/>active reservation?"}
    D4 -- Yes --> S5["Reservation → RELEASED,<br/>notify members"]:::sys
    D4 -- No --> D5{"Someone on the waitlist and<br/>members ＜ max players?"}
    S5 --> D5
    D5 -- Yes --> S6["First in line is promoted to member,<br/>notify them"]:::sys
    D5 -- No --> D6{"Members ＜ min players?"}
    S6 --> D6
    D6 -- No --> E2((( ))):::finish
    D6 -- Yes --> S7["Status → RECRUITING;<br/>unclaimed reservation → RELEASED"]:::sys --> E3((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef user fill:#dbeafe,stroke:#2563eb,color:#0b1b3a
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
```

## 5. Ball reservation

```mermaid
flowchart TD
    S(( )):::start --> D0{"Trigger"}
    D0 -- Automatic --> T1["15 min before start: scheduler checks<br/>groups that asked to reserve a ball"]:::sched
    T1 --> D1{"Group status is FULL?"}
    D1 -- No --> M0["Wait for a manual reservation"]:::sys
    D1 -- Yes --> D2{"Organizer credit ≥ 80<br/>and not banned from reserving?"}
    D0 -- Manual --> U1["In the window (15 min before start → start),<br/>a member of a FULL group taps 'Reserve now'"]:::user
    U1 --> D2b{"That member's credit ≥ 80<br/>and not banned from reserving?"}
    D2 -- No --> F1["Notify all members of the reason<br/>and the balls left"]:::sys
    D2b -- No --> F1
    D2 -- Yes --> D3{"Available balls ＞ 0<br/>and no reservation yet?"}
    D2b -- Yes --> D3
    D3 -- No --> F1
    F1 --> M0
    M0 --> E0((( ))):::finish
    D3 -- Yes --> S1["Transaction: create Reservation(ACTIVE)<br/>until 15 min after start; available balls −1"]:::sys
    S1 --> S2["Notify all members: 'A ball is held at Cxx,<br/>pick it up before HH:mm'"]:::sys
    S2 --> D4{"What happens during the hold?"}
    D4 -- A member scans the kiosk --> U2["Run borrow checks<br/>(ignores available-ball count)"]:::user
    U2 --> S3["Reservation → FULFILLED; the picker owns<br/>the Borrow and pays at their rate"]:::sys
    S3 --> K1["Show 'Slot N is open, take the ball'"]:::kiosk --> E1((( ))):::finish
    D4 -- Below min players,<br/>creator left,<br/>or group cancelled --> S4["Reservation → RELEASED,<br/>notify members"]:::sys --> E2((( ))):::finish
    D4 -- Not picked up<br/>15 min after start --> T2["Reservation → EXPIRED, notify members,<br/>creator's no-show count +1"]:::sched
    T2 --> D5{"3 no-shows in 30 days?"}
    D5 -- Yes --> S5["Cannot reserve for 14 days<br/>(no credit penalty)"]:::sys --> E3((( ))):::finish
    D5 -- No --> E4((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef user fill:#dbeafe,stroke:#2563eb,color:#0b1b3a
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
    classDef kiosk fill:#ffedd5,stroke:#ea580c,color:#3b1a05
    classDef sched fill:#dcfce7,stroke:#16a34a,color:#052e14
```

## 6. Overdue and lost (scheduler)

```mermaid
flowchart TD
    S(( )):::start --> T1["Scheduler runs every 30 s<br/>(also after a time warp or when an admin<br/>taps 'Run scheduler now')"]:::sched
    T1 --> T2["Check each ACTIVE borrow"]:::sched
    T2 --> D0{"Due within 15 min<br/>and not yet reminded?"}
    D0 -- Yes --> T3["Remind the borrower"]:::sched --> E0((( ))):::finish
    D0 -- No --> D1{"Past the due time?"}
    D1 -- No --> E1((( ))):::finish
    D1 -- Yes --> T4["isOverdue = true"]:::sched
    T4 --> D2{"Overdue more than 24 hours?"}
    D2 -- No --> D3{"Fewer than 3 notices, and just overdue<br/>or ≥ 30 min since the last notice?"}
    D3 -- Yes --> T5["Notify the borrower it is overdue"]:::sched --> E2((( ))):::finish
    D3 -- No --> E2
    D2 -- Yes --> T6["Transaction: Borrow → LOST, ball → LOST,<br/>credit −40, NT$500 lost-ball charge"]:::sched
    T6 --> T7["Notify the borrower and admins"]:::sched
    T7 --> D4{"Ball found later?"}
    D4 -- No --> E3((( ))):::finish
    D4 -- Yes --> A1["Admin sets the ball back to AVAILABLE"]:::admin
    A1 --> A2["Choose whether to refund the charge and<br/>restore credit (once per borrow)"]:::admin --> E4((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef sched fill:#dcfce7,stroke:#16a34a,color:#052e14
    classDef admin fill:#fee2e2,stroke:#dc2626,color:#3b0808
```

## 7. Damage verdict

```mermaid
flowchart TD
    S(( )):::start --> D0{"Report source"}
    D0 -- Reported within<br/>5 min of pickup --> S1["DamageReport(PRE_BORROW)<br/>suspect = previous borrower"]:::sys
    D0 -- Reported on return --> S2["DamageReport(RETURN)<br/>suspect = current borrower"]:::sys
    D0 -- Created by admin --> S3["DamageReport(ADMIN)"]:::admin
    S1 --> S4["Ball is PENDING_INSPECTION,<br/>listed for review"]:::sys
    S2 --> S4
    S3 --> S4
    S4 --> A1["Admin reviews ball, source,<br/>description and related borrower"]:::admin
    A1 --> D1{"Verdict"}
    D1 -- NO_ISSUE --> A2["Ball → AVAILABLE"]:::admin
    D1 -- NORMAL_WEAR --> A3["No penalty;<br/>ball defaults to MAINTENANCE"]:::admin
    D1 -- MINOR --> A4["Suspect credit −10;<br/>ball defaults to MAINTENANCE"]:::admin
    D1 -- SEVERE --> A5["Suspect credit −30,<br/>NT$300 damage charge;<br/>ball → DAMAGED"]:::admin
    A2 --> S5["DamageReport → RESOLVED,<br/>write CreditEvent / BallEvent"]:::sys
    A3 --> S5
    A4 --> S5
    A5 --> S5
    S5 --> S6["Notify the suspect of the verdict"]:::sys
    S6 --> D2{"Credit below 60?"}
    D2 -- Yes --> S7["Suspended: cannot borrow<br/>(can still join groups and report crowds)"]:::sys --> E1((( ))):::finish
    D2 -- No --> E2((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
    classDef admin fill:#fee2e2,stroke:#dc2626,color:#3b0808
```
