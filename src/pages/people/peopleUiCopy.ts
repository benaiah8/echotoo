/**
 * Visible P2P (Peer to Peer) copy for the People tab.
 * Interaction logic should import from here only so wording can change
 * without touching join/leave/nav. Internal code stays pair_up.
 */
export const peopleUiCopy = {
  rowAction: "P2P",
  joinToastTitle: "You and others are interested in this event",
  /** Narrow viewport — same confirmation (Duo panel wraps). */
  joinToastTitleCompact: "You and others are interested in this event",
  joinToastTitleLead: "You and others are interested in this event",
  joinToastTitleRest: "",
  joinToastTitleEmoji: "",
  /** Kept for a later two-line toast; Duo panel uses disclosure instead. */
  joinToastSupporting: "See who you sync with.",
  joinToastAddNote: "Add note",
  /**
   * Inline Duo toast link phrase (same typography as title; yellow emphasis).
   * Opens People → Duo (my_plans), not source-post filtered.
   */
  joinToastExplore: "see who's interested",
  /** Visible label retired — info icon uses this as accessible name. */
  joinToastHowLabel: "How does Duo work?",
  joinToastHowBody:
    "Duo helps you find others interested in the same events. Showing interest doesn't mean you've committed to attending.",
  joinToastHowCloseAria: "Close Duo explanation",
  joinToastUndo: "Undo",
  /** Icon-only remove on Duo success toast. */
  joinToastUndoAria: "Remove interest",
  manageTitle: "Duo",
  manageAddNote: "Add note",
  manageEditNote: "Edit note",
  manageLeave: "Leave Duo",
  noteSheetTitleAdd: "Add a note",
  /** Duo note sheet only — not Open Plan, Group Up, or Create. */
  duoNoteSheetTitle: "Add a note to your Duo",
  duoNoteSheetPlaceholder:
    "What would you like others to know about your plans?",
  noteSheetTitleEdit: "Edit note",
  noteSheetHelper: "Anything people should know?",
  /** Shared public Duo / Place Open Plan note guide (one continuous line). */
  noteSheetPlaceholder: "What's on your mind? What are you looking for?",
  /** @deprecated Prefer noteSheetPlaceholder — kept equal for legacy aria/refs. */
  noteSheetPlaceholderLine1: "What's on your mind? What are you looking for?",
  noteSheetPlaceholderLine2: "",
  noteSheetSave: "Save",
  noteSheetCancel: "Cancel",
  noteSheetClear: "Clear",
  noteSaveError: "Couldn't save note.",
  leaveTitle: "Leave Duo?",
  leaveBody: "You'll stop showing as down for this.",
  leaveConfirm: "Leave",
  leaveCancel: "Stay",
  leaveError: "Couldn't leave.",
  joinError: "Couldn't join.",
  undoError: "Couldn't undo.",
  /** Place Duo / Open Plan — visible product language stays Duo */
  openPlanCreateTitle: "Duo",
  openPlanCreateCta: "Save",
  openPlanCreateSuccess: "Your Open Plan is ready ✌️",
  /** Create-success toast title parts (showOpenPlanJoinToast). */
  openPlanCreateSuccessLead: "Your Open Plan is ready",
  openPlanCreateSuccessRest: "",
  openPlanCreateSuccessEmoji: "✌️",
  openPlanCreateError: "Couldn't go down for this.",
  openPlanDateLabel: "Date",
  openPlanTimeLabel: "Time",
  openPlanChooseDate: "Choose a date",
  openPlanDateTime: "Date & time",
  openPlanAddTime: "Add time",
  openPlanClearTime: "Clear time",
  planScheduleOptional: "(optional)",
  planScheduleAddDateTime: "Add date & time",
  openPlanNoteLabel: "Note",
  openPlanNoteOptional: "(optional)",
  /** Open Plan creation helper — above the note canvas (not Duo / Group). */
  openPlanCreateHelper:
    "Create a plan for this post so others can discover and join it.",
  /** Open Plan creation note guide / accessible hint. */
  openPlanCreateNotePlaceholder:
    "What would you like to do? Share your plan for this post.",
  /** Manage / legacy Open Plan note wording (not create canvas). */
  openPlanNotePlaceholder: "What's on your mind? What are you looking for?",
  openPlanPastError: "Pick a future date.",
  openPlanManageTitle: "Duo",
  openPlanDiscardTitle: "You’re exiting Duo",
  openPlanDiscardBody: "Commit before you go?",
  openPlanDiscardKeep: "Keep editing",
  openPlanDiscardExit: "Exit",
  openPlanCancelCta: "Leave Duo",
  openPlanCancelTitle: "Leave Duo?",
  openPlanCancelBody:
    "You'll stop offering this. Pending requests will be closed.",
  openPlanCancelConfirm: "Leave",
  openPlanCancelKeep: "Stay",
  openPlanCancelError: "Couldn't leave.",
  openPlanCancelSuccess: "Left Duo",
  openPlanScheduledLabel: "When",
  /** Aligned with create-success toast; create UI reads openPlanCreateSuccess*. */
  openPlanJoinToastLead: "Your Open Plan is ready",
  openPlanJoinToastRest: "",
  openPlanJoinToastEmoji: "✌️",
  openPlanJoinToastUndoAria: "Undo Place Duo",
  launcherLabel: "P2P",
  launcherSupporting: "Peer to Peer",
  matchDeck: "People",
  emptyList: "No P2P plans yet.",
  /** User-facing Duo destination (internal scope remains my_plans). */
  scopeMyPlans: "Duo",
  scopeDiscover: "Discover",
  scopeOpenPlans: "Plans",
  discoverSegmentToday: "Today",
  discoverSegmentEvents: "Events",
  discoverSegmentPlans: "Plans",
  discoverSegmentAria: "Discover",
  openPlansEmpty: "No open plans yet",
  openPlansEmptyBody:
    "Open Plans will appear here as people start making plans. You can start one from a place post.",
  openPlansEmptyCta: "Create a plan",
  filteredEventsEmpty: "No events found for this date.",
  filteredEventsEmptyBody: "Clear the filter to see other events.",
  filteredPlansEmpty: "No plans found for this date.",
  filteredPlansEmptyBody: "Clear the filter to see other plans.",
  filteredDuoEmpty: "No Duos found for this date.",
  filteredDuoEmptyBody: "Clear the filter to see other Duos.",
  filteredGroupsEmpty: "No groups found for this date.",
  filteredGroupsEmptyBody: "Clear the filter to see other groups.",
  filteredClearCta: "Clear filter",
  filteredEndTitle: "You're all caught up",
  filteredEndBody: "No more results for your selected date.",
  discoverExhaustedTitle: "You're all caught up for now.",
  discoverExhaustedBody: "Check back later to discover more people.",
  todayExploreOtherDates: "See other dates",
  openPlansImDown: "I'm down",
  openPlansRequested: "Requested",
  openPlansWithdraw: "Withdraw",
  openPlansRequestError: "Couldn't send request.",
  openPlansWithdrawError: "Couldn't withdraw.",
  openPlansAlreadyAccepted:
    "Already accepted — check Messages.",
  openPlansPrivacyLine:
    "Requesting shares your name and photo with the host.",
  openPlansNoteLabel: "Note",
  openPlansNoteExpand: "Expand plan note",
  openPlansNoteCollapse: "Collapse plan note",
  openPlansNoteEmpty: "No note on this plan",
  openPlanRequestTitle: "Request to join",
  openPlanRequestNoteLabel: "Message to the host (optional)",
  openPlanRequestNotePlaceholder:
    "Say hi and share why you'd like to join…",
  openPlanRequestSend: "Send request",
  openPlanRequestSending: "Sending…",
  /**
   * Creator Messages → Requests (incoming Open Plan).
   * Label for accept → DM; handler remains acceptOpenPlanRequest.
   */
  openPlanIncomingAccept: "Chat",
  /** Legacy flat host row (unused by grouped inbox). */
  openPlanIncomingPrivacyLine: "Name is revealed after acceptance.",
  /** Intentional privacy: identity_visible_to_host was false / undisclosed. */
  openPlanRequesterNameHidden: "Name hidden",
  /**
   * Identity was disclosed (profile_open_key present) but display_name empty.
   * Not a privacy restriction — do not use Name hidden.
   */
  openPlanRequesterNameMissing: "Someone",
  openPlanIncomingUnavailable: "This plan is no longer available.",
  openPlanIncomingRequestUnavailable: "This request is no longer available.",
  openPlanIncomingAcceptError: "Couldn't accept request.",
  openPlanIncomingAcceptMissingDm:
    "Couldn't open the conversation. Try again.",
  openPlanIncomingLabel: "Open Plan",
  openPlanRequestGroupOpen: "View requests",
  openPlanRequestGroupYours: "Plan",
  openPlanRequestGroupViewPost: "View post",
  openPlanRequestersEmpty: "No pending requests.",
  openPlanRequestersLoadError: "Couldn't load requests.",
  /** Icon-only Discover help (no auto popup). */
  discoverInfoTitle: "Discover",
  discoverInfoBody:
    "Discover helps you meet people beyond your existing plans. You can turn it on or off anytime in Profile Settings.",
  discoverInfoDismiss: "Got it",
  discoverInfoAria: "About Discover",
  discoverSegmentInfoTitle: "Today, Events, and Plans",
  /** People on Discover → Today: today's events and open plans. */
  discoverSegmentInfoToday:
    "Events and open plans happening today. Today stays on today's date.",
  /** People on Discover → Events: Duo on a dated event. */
  discoverSegmentInfoEvents:
    "People interested in an event that already has a time and date. They are up for a Duo, and this is where you find them.",
  /**
   * People on Discover → Plans: down to go from a post or place.
   * The post has no date; they chose the time.
   */
  discoverSegmentInfoPlans:
    "People who created a plan from a place or a post and are down to go with somebody. The post has no date, so they chose the time.",
  discoverSegmentInfoAria: "About Today, Events, and Plans",
  peopleFilterTodayFixed: "Today is fixed to today's date",
  todayEventsHeading: "Events",
  todayPlansHeading: "Plans",
  todayEventsEmpty: "No events today",
  todayPlansEmpty: "No open plans today",
  todaySectionError: "Couldn't load this section.",
  todaySectionRetry: "Try again",
  peopleSearchAria: "Search people",
  peopleSearchPlaceholder: "Name or username",
  peopleSearchClear: "Clear search",
  peopleSearchClose: "Close search",
  peopleFilterAria: "Filter by date",
  peopleFilterClearDate: "Clear date filter",
  discoverFiltersClear: "Clear filters",
  peopleFilterTitle: "Date",
  peopleFilterClear: "Clear",
  peopleFilterClose: "Close filter",
  peopleFilterYoursUnavailable: "Date counts are available on Group New.",
  peopleFilterCountNote:
    "Numbers show available opportunities, not unique people.",
  discoverEmpty: "Nothing to discover yet",
  discoverEmptyBody:
    "New people will appear here as they become available. Check back soon or pull down to refresh.",
  discoverAddedToP2p: "Added to P2P",
  discoverHeartMatched: "You already matched on this plan.",
  discoverHeartWithdrawError: "Couldn't update that heart. Try again.",
  duoHeartConnectionSent: "Connection sent.",
  duoHeartConnectionWithdrawn: "Connection withdrawn.",
  duoHeartMatched: "You're already matched!",
  duoHeartDiscoverSourced: "This heart was added from Discover.",
  duoHeartWithdrawError: "Couldn't update that heart. Try again.",
  discoverToggleError: "Couldn't update People discoverability.",
  discoverToggleOnSuccess: "Discover turned on",
  discoverToggleOffSuccess: "Discover turned off",
  discoverToggleTurnOff: "Turn off",
  /** Profile Privacy settings */
  profileDiscoverTitle: "People discoverability",
  profileDiscoverBody:
    "When on, you can browse Discover, eligible Duos may appear there, and your active Duos and hosted Groups may show on your Profile. When off, those Profile opportunities stay hidden and Discover is locked — joining a specific Event Duo you choose still works.",
  groupUp: "Group Up",
  groupUpCreateTitle: "Group",
  /** Create form panel heading — presentation only. */
  groupUpCreateHeading: "Create your group",
  groupUpCreateCta: "Create group",
  groupUpCreateSuccess: "Group Up created",
  groupUpCreateError: "Couldn't create group. Try again.",
  groupUpSourceLabel: "Source",
  /** Create form source-post context label (outside form fields). */
  groupUpCreateOriginalPostLabel: "Original post",
  groupUpNameLabel: "Group name",
  groupUpNamePlaceholder: "e.g. Saturday hiking crew",
  /** Create form only — keep Messaging renew on `groupUpDescriptionPlaceholder`. */
  groupUpCreateNamePlaceholder: "e.g. Saturday hiking crew",
  groupUpDescriptionLabel: "Description",
  groupUpDescriptionPlaceholder:
    "What's the plan? Share what the group will do and who can join…",
  groupUpCreateDescriptionPlaceholder: "What's the plan, and who can join?",
  groupUpDiscardTitle: "You’re exiting Group",
  groupUpDiscardBody: "Save it before you go?",
  groupUpDiscardKeep: "Keep editing",
  groupUpDiscardExit: "Exit",
  groupUpManageTitle: "Group",
  groupUpDiscoverableLabel: "Discoverable until",
  groupUpOpenGroup: "Open group",
  groupUpCancelCta: "Cancel group",
  groupUpCancelTitle: "Cancel group?",
  groupUpCancelBody:
    "New people won’t be able to request. Your group chat will stay open.",
  groupUpCancelConfirm: "Cancel group",
  groupUpCancelKeep: "Keep group",
  groupUpCancelError: "Couldn't cancel group.",
  groupUpCancelSuccess: "Group canceled",
  groupUpRenewCta: "Renew Group Up",
  groupUpRenewTitle: "Renew Group Up",
  groupUpRenewSuccess: "Group Up renewed",
  groupUpRenewError: "Couldn't renew Group Up.",
  groupUpScheduleLabel: "When",
  groupUpNoDateSet: "No date set",
  groupUpScheduleSave: "Save schedule",
  groupUpScheduleRemove: "Remove date",
  groupUpScheduleUpdateSuccess: "Schedule updated",
  groupUpScheduleUpdateError: "Couldn't update schedule.",
  groupUpScheduleDone: "Done",
  groupUpClose: "Close",
  groupUpFallbackTitle: "Group",
  groupUpPastError: "Pick a future date and time.",
  groupUpSourceSectionLabel: "Source",
  groupUpBrowseEmpty: "No active groups right now.",
  groupUpBrowseTabNew: "New",
  groupUpBrowseTabYours: "Yours",
  groupUpBrowseNewEmpty: "No groups to join yet",
  groupUpBrowseNewEmptyBody:
    "Start a Group Up from a post, or explore what others are planning.",
  groupUpBrowseNewEmptyCta: "Explore posts",
  groupUpBrowseYoursEmptyTitle: "No groups yet",
  groupUpBrowseYoursEmpty:
    "Groups you've joined or requested to join will appear here.",
  groupUpBrowseHostLabel: "Host",
  groupUpBrowseMemberLabel: "Member",
  groupUpRequestSentToast: "Request sent",
  groupUpRequestTitle: "Request to join",
  groupUpRequestNoteLabel: "Message to the host (optional)",
  groupUpRequestNotePlaceholder:
    "Say hi and share why you'd like to join…",
  groupUpRequestSend: "Send request",
  groupUpRequestSending: "Sending…",
  groupUpBrowseJoin: "Join",
  groupUpBrowseRequested: "Requested",
  groupUpBrowseWithdraw: "Withdraw",
  groupUpBrowseYourGroup: "Your group",
  groupUpBrowseRequestError: "Couldn't send request.",
  groupUpBrowseWithdrawError: "Couldn't withdraw.",
  groupUpBrowseFull: "This group is full.",
  groupUpBrowseUnavailable: "This group is no longer available.",
  groupUpBrowseDeclined: "You can't request this group again.",
  groupUpBrowseBlocked: "Can't request this group.",
  groupUpBrowseAlreadyMember: "You're already in this group.",
  groupUpBrowseHostedBy: "Hosted by",
  groupUpBrowseTypeEvent: "Event",
  groupUpBrowseTypePlace: "Post",
  groupUpIncomingLabel: "Group Up",
  groupUpIncomingSomeone: "Someone",
  groupUpIncomingAccept: "Accept",
  groupUpIncomingDecline: "Decline",
  groupUpIncomingAcceptError: "Couldn't accept this request.",
  groupUpIncomingDeclineError: "Couldn't decline this request.",
  groupUpIncomingUnavailable: "This Group Up is no longer available.",
  groupUpIncomingRequestUnavailable: "This request is no longer available.",
  groupUpIncomingAcceptSuccess: "Accepted — they're in the group.",
  groupUpIncomingDeclineSuccess: "Request declined.",
  groupUpRequestGroupLabel: "Group Up",
  groupUpRequestGroupViewPost: "View post",
  groupUpRequestGroupOpen: "View requests",
  groupUpRequestersTitle: "Requests",
  groupUpRequestersEmpty: "No pending requests.",
  groupUpRequestersLoadError: "Couldn't load requests.",
  groupUpCreateNameRequired: "Add a group name.",
  groupUpCreateDescriptionRequired: "Add a short description.",
  p2pNoteLabel: "P2P",
  /** Empty Duo note spacer — no invented intent. */
  duoNoteEmpty: "No note yet",
  duoNoteExpand: "Expand opportunity note",
  duoNoteCollapse: "Collapse opportunity note",
  duoNoteClose: "Close opportunity note",
  /** Small decorative label under the person name in the floating note panel. */
  duoNoteSectionLabel: "Note",
  /** Groups floating note header section. */
  groupUpNoteSectionLabel: "About",
  groupUpNoteEmpty: "No description yet",
  duoNoteExpandAffordance: "More",
  duoNoteCollapseAffordance: "Less",
  deckRetryComplete: "Retry",
  deckRetryLoad: "Try again",
  deckLoadError: "Couldn't load people.",
  deckCaughtUp: "You're all caught up.",
  deckNoActive: "Join a P2P plan to start matching.",
  deckEmpty: "No Duos yet",
  deckEmptyBody:
    "Find an event you'd like to attend and tap Duo to meet others going too.",
  deckEmptyCtaExplore: "Explore events",
  deckCompleteError: "Couldn't open the conversation.",
  deckExpressError: "Couldn't connect right now. Try again.",
  deckConnectUnavailable: "This plan is no longer available.",
  deckGroupsEmpty: "No groups to browse yet.",
  deckCheckGroups: "Check Groups",
  deckCheckPeople: "Back to People",
  deckSeePost: "See post",
  deckClose: "Close Match Deck",
  deckConnect: "Send P2P",
  deckPrev: "Previous person",
  deckNext: "Next person",
  deckOpenProfile: "Open profile",
  deckCloseLabel: "Close",
  deckConnectLabel: "Connect",
  commentComposerCancel: "Cancel",
  commentComposerSend: "Send comment",
  commentComposerSending: "Sending…",
  commentComposerSent: "Message sent.",
  commentComposerSendError: "Couldn't send your comment.",
  commentComposerSentInterestFailed:
    "Your message was sent, but we couldn't add this to your Duo pool.",
  commentComposerUnavailable: "Messaging isn't available for this opportunity.",
  /** Comment composer — anonymous or restricted recipient. */
  commentComposerPlaceholderBreakTheIce: "Say hi…",
  /** `{name}` replaced with a permitted, display-safe recipient label. */
  commentComposerPlaceholderBreakTheIceWith: "Say hi to {name}…",
  deckConnectedLabel: "Connected",
  /** Profile rail Connect success (same Duo toast layout). */
  profileConnectToast: "You're connected",
  profileConnectToastUndoAria: "Undo connect",
  profileDisconnectedToast: "You're no longer connected",
  profileDisconnectedToastUndoAria: "Undo leave",
  deckPrevLabel: "Prev",
  deckNextLabel: "Next",
  /** People shell Phase 1A dock / strip */
  shellDockAria: "People navigation",
  shellSubmodeAria: "People submodes",
  shellModeSwitchAria: "People destinations",
  shellBack: "Back",
  shellDuo: "Duo",
  shellGroups: "Groups",
  /** Groups Back-adjacent Yours toggle (discovery → Yours). */
  groupUpYoursControlAria: "Your groups",
  /** Visible label on Groups discovery secondary control. */
  groupUpYoursControlLabel: "Yours",
  /** Groups Back-adjacent Yours toggle (Yours → discovery). */
  groupUpDiscoverControlAria: "Discover groups",
  /** Visible label on Groups Yours secondary control. */
  groupUpDiscoverControlLabel: "Discover",
  /** Subtle context label above Groups action while browsing Yours. */
  groupUpYoursContextLabel: "Your groups",
  /** Shell-facing Group idle CTA (none → request_group_up). Copy only; RPC unchanged. */
  groupUpShellRequest: "Join",
  groupUpShellOpen: "Open",
} as const;
