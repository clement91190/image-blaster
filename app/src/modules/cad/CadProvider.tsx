import { CadbuildrProvider } from '@cadbuildr/sdk-react'
import type { ReactNode } from 'react'
import { CadErrorBoundary } from './CadErrorBoundary'

// Supplies the kernel-api endpoint + auth to every CAD object. Values come from
// env (.env): a local kernel-api needs no real token, the hosted endpoint needs
// a cbv1 session token (or a keyId for the browser mint flow). Building CAD
// objects needs neither — only live meshing in the browser does.
const baseUrl = (import.meta.env.VITE_KERNEL_API_BASE_URL as string | undefined) || undefined
const keyId = (import.meta.env.VITE_CADBUILDR_KEY_ID as string | undefined) || undefined
const envToken = (import.meta.env.VITE_CADBUILDR_SESSION_TOKEN as string | undefined) || undefined

// CadbuildrProvider requires keyId OR sessionToken (mutually exclusive) even
// against a no-auth local kernel-api, which ignores the token. Fall back to a
// placeholder so the provider never throws and blanks the scene.
const auth = keyId ? { keyId } : { sessionToken: envToken || 'local-dev' }

export function CadProvider({ children }: { children: ReactNode }) {
  return (
    <CadErrorBoundary>
      <CadbuildrProvider baseUrl={baseUrl} {...auth} projectKey="image-blaster">
        {children}
      </CadbuildrProvider>
    </CadErrorBoundary>
  )
}
