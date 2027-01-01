"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, UserMinus, X } from "lucide-react";
import { getSessionUserId, getSessionUsername } from "@/utils/authSession";
import ConversationHeader from "./ConversationHeader";
import {
  MessengerChatSkeleton,
  MessengerConversationSkeleton,
} from "@/components/skeleton/MessengerSkeleton";
import {
  PhoneIcon as Phone,
  VideoIcon as Video,
  InfoIcon as Info,
  InfoActiveIcon as InfoActive,
} from "@/components/common/ReferenceIcons";
import type { Message } from "@/types/User";
import MessageList from "./MessageList";
import { usePendingMessages } from '@/upload/usePendingMessages';
import {
  addGroupMembers,
  getGroupMessages,
  sendGroupMessage,
  startGroupCall,
  renameGroup,
  removeGroupMember,
  leaveGroup,
  toggleGroupMute,
  recallGroupMessage,
  deleteGroupMessageForMe,
  type GroupConversation as Group,
  type GroupMember,
} from "@/services/GroupService";
import {
  useGroupStore,
  loadGroup,
  receiveGroupMessage,
  prependGroupMessages,
  readGroup,
  removeGroup,
  setGroupMuted,
  receiveGroupMessageRecalled,
  removeGroupMessageLocal,
  addPendingGroupMessage,
  resolvePendingGroupMessage,
} from "@/store/groups";
import {
  compressImageIfNeeded,
  getMediaDimensions,
  preloadImageUrl,
} from "@/utils/compressMedia";
import { sentDraft, type GroupDraft } from "./groupDraft";
import MessageInput from "./MessageInput";
import GroupPicker from "./GroupPicker";
import { enqueue, legacy } from '@/upload/engine';
import GroupAvatar from "./GroupAvatar";
import { announceCallWindow, isMobileCallClient, openCallWindow } from "@/components/call/group/lifecycle";
import { pauseAllNonCallMedia } from "@/utils/callMediaLock";
import messenger from "./MessengerWorkspace.module.scss";
import styles from "./GroupConversation.module.scss";
export type { GroupDraft } from "./groupDraft";

export default function GroupConversation({
  groupId,
  users,
  onBack,
  preview = false,
  drafts,
  onUpdated,
}: {
  groupId: string;
  users: GroupMember[];
  onBack: () => void;
  preview?: boolean;
  drafts: React.MutableRefObject<Record<string, GroupDraft>>;
  onUpdated: (group: Group) => void;
}) {
  const group = useGroupStore((state) =>
    state.groups.find((g) => g._id === groupId),
  );
  const conversation = useGroupStore((state) => state.conversations[groupId]);
  const messages = conversation?.messages;
  const displayMessages = useMemo(
    () =>
      (messages || []).map(
        (m): Message => ({
          id: m._id,
          _id: m._id,
          content: m.text,
          message: m.text,
          senderId: m.sender._id,
          receiverId: groupId,
          read: m.readBy.length > 1,
          createdAt: m.createdAt,
          updatedAt: m.createdAt,
          mediaUrl: m.mediaUrl,
          mediaType: m.mediaType,
          fileName: m.fileName,
          clientKey: m.clientKey,
          pendingUpload: m.pendingUpload,
          mediaWidth: m.mediaWidth,
          mediaHeight: m.mediaHeight,
          replyTo: m.replyTo?._id,
          call: m.call,
          type: m.type || "user",
          isRecalled: Boolean(m.isRecalled),
          recalledAt: m.recalledAt || null,
        }),
      ),
    [messages, groupId],
  );
  const replyMessages = useMemo(
    () => [
      ...displayMessages,
      ...(messages || []).flatMap((m) =>
        m.replyTo &&
        !displayMessages.some((item) => item._id === m.replyTo?._id)
          ? [
              {
                id: m.replyTo._id,
                _id: m.replyTo._id,
                content: m.replyTo.text,
                message: m.replyTo.text,
                senderId: m.replyTo.sender._id,
                receiverId: groupId,
                read: false,
                createdAt: "",
                updatedAt: "",
              },
            ]
          : [],
      ),
    ],
    [displayMessages, messages, groupId],
  );
  const [draft, setDraft] = useState(drafts.current[groupId]?.text || "");
  const [file, setFile] = useState<File | undefined>(
    drafts.current[groupId]?.file,
  );
  const [reply, setReply] = useState(drafts.current[groupId]?.reply);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [invite, setInvite] = useState(false);
  const [details, setDetails] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmKick, setConfirmKick] = useState<GroupMember | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!conversation);
  const showChatSkeleton =
    loading && !messages?.length && Boolean(group?.lastMessage);
  const [sending, setSending] = useState(false);
  const [paging, setPaging] = useState(false);
  const [retry, setRetry] = useState(0);
  const selection = useRef(groupId);
  const calling = useRef(false);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const ownId = getSessionUserId() || "";
  const visibleMessages = usePendingMessages(displayMessages, ownId, 'group', groupId);
  const isGroupCreator = Boolean(group && ownId && group.creator === ownId);
  const attachments = useRef(
    drafts.current[groupId]?.attachments || { files: [] },
  );

  // If the current user was removed from or left this group after it was loaded, exit back to inbox cleanly
  const hadGroupRef = useRef(false);
  useEffect(() => {
    if (group) {
      hadGroupRef.current = true;
    } else if (hadGroupRef.current && !loading && !error) {
      onBack();
    }
  }, [loading, group, error, onBack]);

  const handleRecallGroupMessage = async (messageId: string) => {
    setError("");
    try {
      const res = await recallGroupMessage(groupId, messageId);
      receiveGroupMessageRecalled({
        groupId,
        messageId,
        recalledAt: res.recalledAt,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể thu hồi tin nhắn.");
    }
  };

  const handleDeleteGroupMessageForMe = async (messageId: string) => {
    setError("");
    try {
      await deleteGroupMessageForMe(groupId, messageId);
      removeGroupMessageLocal(groupId, messageId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể xóa tin nhắn.");
    }
  };

  const handleKickMember = async (member: GroupMember) => {
    if (saving || !isGroupCreator) return;
    setSaving(true);
    setError("");
    try {
      const { group: next } = await removeGroupMember(groupId, member._id);
      onUpdated(next);
      setConfirmKick(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể xóa thành viên.");
    } finally {
      setSaving(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await leaveGroup(groupId);
      removeGroup(groupId);
      setConfirmLeave(false);
      onBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể rời khỏi nhóm.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleGroupMute = async () => {
    if (!group || saving) return;
    const nextMuted = !group.muted;
    setGroupMuted(groupId, nextMuted);
    try {
      await toggleGroupMute(groupId, nextMuted);
    } catch (e) {
      setGroupMuted(groupId, !nextMuted);
      setError(
        e instanceof Error ? e.message : "Không thể cập nhật thông báo nhóm.",
      );
    }
  };

  useEffect(() => {
    drafts.current[groupId] = {
      text: draft,
      file,
      reply,
      attachments: attachments.current,
    };
  }, [draft, file, reply, groupId, drafts]);

  useEffect(() => {
    if (!file) {
      setFilePreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setFilePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const sync = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== groupId) return;
      const value = drafts.current[groupId];
      setDraft(value?.text || "");
      setFile(value?.file);
      setReply(value?.reply);
    };
    window.addEventListener("group:draft-sent", sync);
    return () => window.removeEventListener("group:draft-sent", sync);
  }, [groupId, drafts]);

  useEffect(() => {
    selection.current = groupId;
    let active = true;
    setError("");
    void loadGroup(groupId)
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      selection.current = "";
    };
  }, [groupId, retry]);

  useEffect(() => {
    if (details && group) {
      setName(group.name || "");
    }
  }, [details, group]);

  const lastId = messages?.[messages.length - 1]?._id;
  useEffect(() => {
    if (!lastId) return;
    list.current?.scrollTo({ top: list.current.scrollHeight });
    void readGroup(groupId, lastId).catch((e) => {
      if (selection.current === groupId) setError(e.message);
    });
  }, [lastId, groupId]);

  const send = async () => {
    if (sending || (!draft.trim() && !file)) return;
    const submitted = { text: draft, file, reply };
    const target = groupId;
    setSending(true);
    setError("");
    try {
      const { message } = await sendGroupMessage(
        target,
        submitted.text,
        submitted.file,
        submitted.reply?._id,
      );
      receiveGroupMessage({ groupId: target, message });
      drafts.current[target] = sentDraft(
        drafts.current[target] || submitted,
        submitted,
      );
      window.dispatchEvent(
        new CustomEvent("group:draft-sent", { detail: target }),
      );
    } catch (e) {
      if (selection.current === target)
        setError(e instanceof Error ? e.message : "Gửi tin nhắn thất bại.");
    } finally {
      if (selection.current === target) setSending(false);
    }
  };

  const submit = async (
    text: string,
    attachment?: File,
    includeReply = true,
  ) => {
    const target = groupId;
    const submitted = { text, reply: includeReply ? reply : undefined };
    const tempId = `group_temp_${crypto.randomUUID()}`;
    const rawKind = attachment?.type.split("/")[0];
    const mediaType: "image" | "video" | "audio" | "file" | undefined =
      rawKind === "image" || rawKind === "video" || rawKind === "audio"
        ? rawKind
        : attachment ? "file" : undefined;
    const myId = getSessionUserId();
    if (!myId) return;
    const localUrl = attachment ? URL.createObjectURL(attachment) : undefined;
    const dims = attachment && localUrl ? await getMediaDimensions(attachment, localUrl) : null;
    if (getSessionUserId() !== myId) {
      if (localUrl) URL.revokeObjectURL(localUrl);
      return;
    }
    const meMember = group?.members.find((m) => m._id === myId) ||
      users.find((u) => u._id === myId) || {
        _id: myId,
        username: getSessionUsername() || "Bạn",
      };

    addPendingGroupMessage(target, {
      _id: tempId,
      clientKey: tempId,
      conversationId: target,
      sender: meMember,
      text: text.trim(),
      mediaUrl: localUrl,
      mediaType,
      fileName: attachment?.name,
      mediaWidth: dims?.width,
      mediaHeight: dims?.height,
      pendingUpload: Boolean(attachment),
      replyTo: submitted.reply
        ? {
            _id: submitted.reply._id,
            text: submitted.reply.text,
            sender: submitted.reply.sender,
          }
        : undefined,
      readBy: myId ? [myId] : [],
      createdAt: new Date().toISOString(),
    });

    try {
      const { message } = attachment && !legacy
        ? await enqueue({id:tempId,purpose:'group',files:[attachment],data:{groupId:target,text,replyTo:submitted.reply?._id}}) as Awaited<ReturnType<typeof sendGroupMessage>>
        : await sendGroupMessage(target,text,attachment ? await compressImageIfNeeded(attachment) : undefined,submitted.reply?._id);
      if (message.mediaType === "image" && message.mediaUrl && !message.mediaUrl.startsWith('/api/media/private/')) {
        await preloadImageUrl(message.mediaUrl);
      }
      if (localUrl) URL.revokeObjectURL(localUrl);
      if (getSessionUserId() !== myId) return;
      if (!attachment || legacy) resolvePendingGroupMessage(target, tempId, message);
      drafts.current[target] = sentDraft(
        drafts.current[target] || submitted,
        submitted,
      );
      window.dispatchEvent(
        new CustomEvent("group:draft-sent", { detail: target }),
      );
    } catch (err) {
      if (localUrl) URL.revokeObjectURL(localUrl);
      removeGroupMessageLocal(target, tempId);
      throw err;
    }
  };

  const older = async () => {
    if (!conversation?.nextCursor || paging) return;
    const target = groupId;
    const height = list.current?.scrollHeight || 0;
    setPaging(true);
    try {
      const page = await getGroupMessages(target, conversation.nextCursor);
      prependGroupMessages(target, page);
      if (selection.current === target)
        requestAnimationFrame(() => {
          if (list.current)
            list.current.scrollTop = list.current.scrollHeight - height;
        });
    } catch (e) {
      if (selection.current === target)
        setError(e instanceof Error ? e.message : "Không thể tải tin nhắn.");
    } finally {
      if (selection.current === target) setPaging(false);
    }
  };

  const call = async (type: "audio" | "video") => {
    if (calling.current) return;
    pauseAllNonCallMedia();
    const mobile = isMobileCallClient();
    const popup = openCallWindow("about:blank", "_blank");
    if (!popup && !mobile) {
      setError("Hãy cho phép cửa sổ bật lên để bắt đầu cuộc gọi.");
      return;
    }
    calling.current = true;
    try {
      const { call } = await startGroupCall(
        groupId,
        type,
        (group?.members || [])
          .filter((m) => m._id !== ownId)
          .map((m) => m._id),
      );
      const targetUrl = `/call-modal?groupId=${encodeURIComponent(
        call.groupId,
      )}&callId=${encodeURIComponent(call.callId)}`;
      if (!popup) {
        window.location.assign(targetUrl);
        return;
      }
      announceCallWindow(popup, { callId: call.callId });
      popup.location.replace(targetUrl);
    } catch (e) {
      popup?.close();
      setError(e instanceof Error ? e.message : "Không thể bắt đầu cuộc gọi.");
    } finally {
      calling.current = false;
    }
  };

  const openDetails = (focusRename = false) => {
    setName(group?.name || "");
    setDetails((prev) => (focusRename ? true : !prev));
    if (focusRename) {
      setTimeout(() => renameInputRef.current?.focus(), 60);
    }
  };

  const otherMembers = useMemo(
    () => (group?.members || []).filter((m) => m._id !== ownId),
    [group?.members, ownId],
  );

  const memberNameLookup = useMemo(() => {
    const map = new Map<string, GroupMember>();
    for (const u of users) map.set(u._id, u);
    for (const m of group?.members || []) {
      map.set(m._id, { ...(map.get(m._id) || {}), ...m });
    }
    return map;
  }, [users, group?.members]);

  if (!group && loading) {
    return (
      <div
        className={`${styles.conversationShell} ${preview ? styles.preview : ""}`}
      >
        <MessengerConversationSkeleton preview={preview} />
      </div>
    );
  }

  return (
    <div
      className={`${styles.conversationShell} ${preview ? styles.preview : ""}`}
    >
      <section
        className={`${styles.conversation} ${messenger.conversationPane}`}
        aria-label="Hội thoại nhóm"
      >
        <ConversationHeader
          preview={preview}
          onBack={onBack}
          onTitleClick={() => openDetails(false)}
          title={group?.name || "Hội thoại nhóm"}
          avatar={
            <GroupAvatar
              members={
                otherMembers.length ? otherMembers : group?.members || []
              }
              size={preview ? 32 : 40}
            />
          }
          metadata={group ? `${group.members.length} thành viên` : "Đang tải…"}
          actions={
            <div className={messenger.callControls}>
              <button
                type="button"
                aria-label="Gọi thoại nhóm"
                disabled={!group}
                onClick={() => {
                  void call("audio");
                }}
              >
                <Phone />
              </button>
              <button
                type="button"
                aria-label="Gọi video nhóm"
                disabled={!group}
                onClick={() => {
                  void call("video");
                }}
              >
                <Video />
              </button>
              <button
                type="button"
                aria-label="Thông tin nhóm"
                aria-pressed={details}
                onClick={() => openDetails(false)}
              >
                {details ? <InfoActive /> : <Info />}
              </button>
            </div>
          }
        />

        {error && (
          <div role="alert" className={styles.error}>
            {error}{" "}
            {!group && (
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setRetry((x) => x + 1);
                }}
              >
                Thử lại
              </button>
            )}
          </div>
        )}

        <div
          className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-4 bg-[var(--ig-primary-background)] ${messenger.messages}`}
          ref={list}
          onScroll={(event) => {
            if (event.currentTarget.scrollTop < 80 && conversation?.hasMore)
              void older();
          }}
        >
          {conversation?.hasMore && (
            <button
              type="button"
              className={styles.load}
              disabled={paging}
              onClick={() => {
                void older();
              }}
            >
              {paging ? "Đang tải…" : "Tin nhắn trước"}
            </button>
          )}

          {!loading && group && !conversation?.hasMore && (
            <div className={styles.groupIdentityCard}>
              <GroupAvatar
                members={otherMembers.length ? otherMembers : group.members}
                size={preview ? 68 : 84}
                label={group.name}
              />
              <h3>{group.name}</h3>
              <p>Nhóm · {group.members.length} thành viên</p>
              {!preview && (
                <div className={styles.groupIdentityActions}>
                  {isGroupCreator && (
                    <button type="button" onClick={() => openDetails(true)}>
                      Đổi tên nhóm
                    </button>
                  )}
                  <button type="button" onClick={() => setInvite(true)}>
                    Thêm người
                  </button>
                </div>
              )}
            </div>
          )}

          {showChatSkeleton && <MessengerChatSkeleton />}

          <MessageList
            messages={visibleMessages}
            replyMessages={replyMessages}
            userId={ownId || ""}
            senders={group?.members || users}
            showNames
            preview={preview}
            onReply={(id) => setReply(messages?.find((m) => m._id === id))}
            onRecallMessage={handleRecallGroupMessage}
            onDeleteMessageForMe={handleDeleteGroupMessageForMe}
            onCallBack={(type) => {
              void call(type);
            }}
          />
        </div>

        <MessageInput
          attachmentDraft={attachments.current}
          onSubmit={submit}
          message={draft}
          setMessage={setDraft}
          handleSendMessage={() => {
            void send();
          }}
          handleKeyPress={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          inputLabel="Tin nhắn nhóm"
          replyTo={reply?._id}
          clearReplyTo={() => setReply(undefined)}
          messages={replyMessages}
          availableUsers={group?.members || users}
          userId={ownId || ""}
          replyToMediaType={reply?.mediaType}
          file={file || null}
          setFile={(value) => setFile(value || undefined)}
          filePreview={filePreview}
          setFilePreview={setFilePreview}
          fileInputRef={input}
        />
      </section>

      {/* Official ImageLyferight-side "Chi tiết" drawer panel */}
      {details && group && (
        <aside
          className={styles.detailsDrawer}
          aria-label="Chi tiết hội thoại nhóm"
        >
          <header className={styles.detailsHeader}>
            <h2>Chi tiết</h2>
            <button
              type="button"
              aria-label="Đóng chi tiết nhóm"
              disabled={saving}
              onClick={() => setDetails(false)}
            >
              <X size={22} />
            </button>
          </header>

          <div className={styles.detailsBody}>
            <div
              className={styles.muteRow}
              onClick={() => {
                void handleToggleGroupMute();
              }}
            >
              <span className={styles.muteLeft}>
                <Bell size={20} strokeWidth={1.8} />
                <span>Tắt thông báo về tin nhắn</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(group.muted)}
                aria-label="Tắt thông báo về tin nhắn"
                className={`${styles.muteToggle} ${group.muted ? styles.muteToggleOn : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleToggleGroupMute();
                }}
              />
            </div>

            {isGroupCreator ? (
              <div className={styles.detailsSection}>
                <div className={styles.detailsSectionHead}>
                  <h3>Thay đổi tên nhóm</h3>
                </div>
                <form
                  className={styles.renameRow}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (saving || !name.trim() || name.trim() === group.name)
                      return;
                    setSaving(true);
                    setError("");
                    try {
                      const { group: next } = await renameGroup(
                        groupId,
                        name.trim(),
                      );
                      onUpdated(next);
                    } catch (err) {
                      setError(
                        err instanceof Error
                          ? err.message
                          : "Không thể đổi tên nhóm.",
                      );
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  <input
                    ref={renameInputRef}
                    aria-label="Tên nhóm"
                    maxLength={100}
                    value={name}
                    placeholder="Nhập tên nhóm..."
                    onChange={(e) => setName(e.target.value)}
                  />
                  <button
                    type="submit"
                    disabled={
                      saving || !name.trim() || name.trim() === group.name
                    }
                  >
                    {saving ? "Đang lưu…" : "Lưu"}
                  </button>
                </form>
              </div>
            ) : (
              <div className={styles.detailsSection}>
                <div className={styles.detailsSectionHead}>
                  <h3>Tên nhóm</h3>
                </div>
                <p className={styles.readonlyGroupName}>{group.name}</p>
                <p className={styles.creatorHint}>
                  Chỉ người tạo nhóm mới có quyền đổi tên và xóa thành viên.
                </p>
              </div>
            )}

            <div className={styles.detailsSection} style={{ borderBottom: 0 }}>
              <div className={styles.detailsSectionHead}>
                <h3>Thành viên ({group.members.length})</h3>
                <button
                  type="button"
                  className={styles.addPeopleLink}
                  onClick={() => setInvite(true)}
                >
                  Thêm người
                </button>
              </div>
            </div>

            <div className={styles.memberList}>
              {group.members.map((member) => {
                const enriched = memberNameLookup.get(member._id) || member;
                const displayName =
                  enriched.fullName?.trim() || enriched.username;
                const isMe = member._id === ownId;
                const isCreator = group.creator === member._id;
                return (
                  <div key={member._id} className={styles.memberRow}>
                    <GroupAvatar members={[enriched]} size={48} />
                    <div className={styles.memberMeta}>
                      <strong>
                        {displayName}
                        {isMe ? " (Bạn)" : ""}
                      </strong>
                      <span>
                        {enriched.username}
                        {isCreator ? " · Quản trị viên" : ""}
                      </span>
                    </div>
                    {isGroupCreator && !isMe && (
                      <button
                        type="button"
                        className={styles.kickBtn}
                        title={`Xóa ${displayName} khỏi nhóm`}
                        aria-label={`Xóa ${displayName} khỏi nhóm`}
                        disabled={saving}
                        onClick={() => setConfirmKick(enriched)}
                      >
                        <UserMinus size={16} />
                        <span>Xóa</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className={styles.leaveFooter}>
              <button
                type="button"
                className={styles.leaveBtn}
                disabled={saving}
                onClick={() => setConfirmLeave(true)}
              >
                Rời khỏi nhóm
              </button>
            </div>

            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
          </div>
        </aside>
      )}

      {confirmKick && (
        <div
          className={styles.overlay}
          onClick={() => !saving && setConfirmKick(null)}
        >
          <div
            className={styles.confirmModal}
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Xóa khỏi nhóm?</h3>
            <p>
              Bạn có chắc chắn muốn xóa{" "}
              <strong>
                {confirmKick.fullName?.trim() || confirmKick.username}
              </strong>{" "}
              khỏi nhóm {group?.name}?
            </p>
            <div className={styles.confirmActions}>
              <button
                type="button"
                className={styles.cancelBtn}
                disabled={saving}
                onClick={() => setConfirmKick(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={saving}
                onClick={() => void handleKickMember(confirmKick)}
              >
                {saving ? "Đang xóa..." : "Xóa khỏi nhóm"}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmLeave && (
        <div
          className={styles.overlay}
          onClick={() => !saving && setConfirmLeave(false)}
        >
          <div
            className={styles.confirmModal}
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Rời khỏi nhóm?</h3>
            <p>
              Bạn sẽ không còn nhận được tin nhắn từ nhóm{" "}
              <strong>{group?.name}</strong> và các thành viên khác sẽ thấy
              thông báo bạn đã rời nhóm.
            </p>
            <div className={styles.confirmActions}>
              <button
                type="button"
                className={styles.cancelBtn}
                disabled={saving}
                onClick={() => setConfirmLeave(false)}
              >
                Hủy
              </button>
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={saving}
                onClick={() => void handleLeaveGroup()}
              >
                {saving ? "Đang xử lý..." : "Rời khỏi nhóm"}
              </button>
            </div>
          </div>
        </div>
      )}

      {invite && group && (
        <GroupPicker
          preview={preview}
          title="Thêm người"
          users={users}
          excluded={group.members.map((m) => m._id)}
          onClose={() => setInvite(false)}
          onSubmit={async (ids) => {
            const { group: next } = await addGroupMembers(groupId, ids);
            onUpdated(next);
          }}
        />
      )}
    </div>
  );
}
