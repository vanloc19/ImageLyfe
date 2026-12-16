"use client";
import React, { useRef } from "react";
import MessengerComponent from "./MessengerWorkspace";

interface MessengerClientWrapperProps {
  initialUserId?: string | null;
  initialGroupId?: string | null;
}

export default function MessengerClientWrapper({
  initialUserId = null,
  initialGroupId = null,
}: MessengerClientWrapperProps) {
  const ringtoneRef = useRef<HTMLAudioElement>(null);

  return (
    <>
      <audio ref={ringtoneRef} src="/RingTone.mp3" loop />
      <MessengerComponent
        ringtoneRef={ringtoneRef}
        initialUserId={initialUserId}
        initialGroupId={initialGroupId}
      />
    </>
  );
}
