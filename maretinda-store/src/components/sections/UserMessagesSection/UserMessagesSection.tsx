'use client'

import { Suspense } from 'react'

import { ChatInbox } from '@/components/organisms/Messaging/ChatInbox'

export const UserMessagesSection = () => (
	// ChatInbox reads the open conversation from the URL
	<Suspense>
		<ChatInbox />
	</Suspense>
)
