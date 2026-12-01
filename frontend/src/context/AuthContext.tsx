import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

import type {
  AuthContextType,
  FaceEnrollPayload,
  FaceVerifyPayload,
  LoginChallengeResponse,
  LoginCredentials,
  RegisterCredentials,
  User,
} from '@/types/auth'

import {
  ApiError,
  api,
  clearSessionHint,
  hasSessionHint,
  onAuthExpired,
} from '@/services/api'
import { CinemaCountOverlay } from '@/components/ui/CinemaCountOverlay'


const AuthContext = createContext<AuthContextType | undefined>(undefined)

function isAuthRejection(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403)
}


export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    return onAuthExpired(() => {
      setUser(null)
      setError(null)
      setIsLoading(false)
    })
  }, [])

  useEffect(() => {
    let isMounted = true

    async function initializeAuth() {
      if (!hasSessionHint()) {
        setIsLoading(false)
        return
      }

      try {
        const currentUser = await api.getMe()
        if (isMounted) {
          setUser(currentUser)
        }
      } catch (err) {
        if (isMounted && isAuthRejection(err)) {
          clearSessionHint()
          setUser(null)
        }
      } finally {
        if (isMounted) {
          setIsLoading(false)
        }
      }
    }

    initializeAuth()

    return () => {
      isMounted = false
    }
  }, [])

  const refreshUser = useCallback(async (): Promise<User | null> => {
    if (!hasSessionHint()) {
      setUser(null)
      return null
    }

    try {
      const currentUser = await api.getMe()
      setUser(currentUser)
      return currentUser
    } catch (err) {
      if (isAuthRejection(err)) {
        clearSessionHint()
        setUser(null)
      }
      return null
    }
  }, [])

  const runAuthAction = useCallback(
    async (action: () => Promise<User>, fallbackMessage: string): Promise<User> => {
      setIsLoading(true)
      setError(null)
      try {
        const nextUser = await action()
        setUser(nextUser)
        return nextUser
      } catch (err) {
        const message = err instanceof Error ? err.message : fallbackMessage
        setError(message)
        throw err
      } finally {
        setIsLoading(false)
      }
    },
    [],
  )

  const runChallengeAction = useCallback(
    async (
      action: () => Promise<LoginChallengeResponse>,
      fallbackMessage: string,
    ): Promise<LoginChallengeResponse> => {
      setIsLoading(true)
      setError(null)
      try {
        const res = await action()
        if (!res.requires_face_verification && res.authenticated_user) {
          setUser(res.authenticated_user)
        }
        return res
      } catch (err) {
        const message = err instanceof Error ? err.message : fallbackMessage
        setError(message)
        throw err
      } finally {
        setIsLoading(false)
      }
    },
    [],
  )

  const login = useCallback(
    (credentials: LoginCredentials): Promise<LoginChallengeResponse> =>
      runChallengeAction(() => api.login(credentials), 'Login failed'),
    [runChallengeAction],
  )

  const verifyFaceLogin = useCallback(
    (payload: FaceVerifyPayload): Promise<User> =>
      runAuthAction(async () => (await api.verifyFace(payload)).user, 'Face verification failed'),
    [runAuthAction],
  )

  const enrollFaceAndLogin = useCallback(
    (payload: FaceEnrollPayload): Promise<User> =>
      runAuthAction(async () => (await api.enrollFace(payload)).user, 'Face enrollment failed'),
    [runAuthAction],
  )

  const register = useCallback(
    (credentials: RegisterCredentials): Promise<User> =>
      runAuthAction(
        async () => (await api.register(credentials)).user,
        'Registration failed',
      ),
    [runAuthAction],
  )

  const loginWithGoogle = useCallback(
    (credential: string): Promise<LoginChallengeResponse> =>
      runChallengeAction(() => api.loginWithGoogle(credential), 'Google sign-in failed'),
    [runChallengeAction],
  )

  const availPlan = useCallback(
    (planSlug: string): Promise<User> =>
      runAuthAction(() => api.availPlan(planSlug), 'Failed to avail plan'),
    [runAuthAction],
  )

  const logout = useCallback(async (): Promise<void> => {
    setIsLoggingOut(true)
    try {
      await api.logout()
      // Brief loading animation duration for smooth feedback
      await new Promise((resolve) => setTimeout(resolve, 750))
    } finally {
      setUser(null)
      setError(null)
      setIsLoggingOut(false)
    }
  }, [])

  const clearError = useCallback(() => setError(null), [])


  return (
    <AuthContext.Provider
      value={{
        user,

        isAuthenticated:
          !!user,

        isLoading,

        isLoggingOut,

        error,

        login,

        verifyFaceLogin,

        enrollFaceAndLogin,

        register,

        loginWithGoogle,

        availPlan,

        logout,

        refreshUser,

        clearError,
      }}
    >
      {children}
      <CinemaCountOverlay visible={isLoggingOut} durationMs={720} label="Signing out" />
    </AuthContext.Provider>
  )
}


export function useAuth():
  AuthContextType {

  const context =
    useContext(
      AuthContext,
    )


  if (!context) {
    throw new Error(
      'useAuth must be used within an AuthProvider',
    )
  }


  return context
}