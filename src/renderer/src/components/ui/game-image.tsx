import React, { ImgHTMLAttributes, useRef, useState } from 'react'
import smartcrop from 'smartcrop'
import { artworkSession, useAttachmentStore } from '~/stores/useAttachmentStore'
import { cn, createAttachmentUrl } from '~/utils'

interface GameImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  gameId: string
  type: 'background' | 'cover' | 'icon' | 'logo' | string
  onUpdated?: (image: HTMLImageElement) => void
  fallback?: React.ReactNode
  fit?: 'cover' | 'contain'
  forceSmartCrop?: boolean
  shadow?: boolean
  flips?: boolean
  blur?: boolean
  blurType?: 'bigposter' | 'poster' | 'smallposter'
  initialMask?: boolean
  variant?: 'tile' | 'preview'
}

export const GameImage: React.FC<GameImageProps> = ({
  gameId,
  type,
  className,
  onError,
  onUpdated,
  fallback = <div>No Pictures</div>,
  fit = 'cover',
  forceSmartCrop = false,
  shadow = false,
  flips = false,
  blur = false,
  blurType = 'poster',
  initialMask = false,
  variant,
  ...imgProps
}) => {
  const [isLoaded, setIsLoaded] = useState(false)
  const [failedVariant, setFailedVariant] = useState<string>()
  const maskRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const [objectPosition, setObjectPosition] = useState('center')

  const attachmentId = `images/${type}.webp`
  const attachmentInfo = useAttachmentStore((s) => s.attachments.game?.[gameId]?.[attachmentId])
  const timestamp = attachmentInfo?.timestamp ?? artworkSession
  const original = createAttachmentUrl('game', gameId, attachmentId, timestamp)
  const thumbnail = variant && original + '&bp=' + variant
  const attachmentUrl = thumbnail && thumbnail !== failedVariant ? thumbnail : original

  const blurClassMap: Record<'bigposter' | 'poster' | 'smallposter', string> = {
    bigposter: 'filter blur-[36px]',
    poster: 'filter blur-[24px]',
    smallposter: 'filter blur-[8px]'
  }

  if (attachmentInfo?.error) {
    return <>{fallback}</>
  }

  const clearMaskOverlay = (): void => {
    if (maskRef.current) {
      setTimeout(() => {
        if (maskRef.current) {
          maskRef.current.style.display = 'none'
        }
      }, 300)
    }
  }

  const smartCrop = async (): Promise<void> => {
    const img = imgRef.current
    if (img && fit === 'cover' && (forceSmartCrop || type === 'cover')) {
      // bigPoster in recent games also need smart crop
      try {
        await img.decode?.()

        const clientRatio = img.clientWidth / img.clientHeight
        const imgRatio = img.naturalWidth / img.naturalHeight

        // Symmetric metric for aspect ratio difference:
        // - swapping imgRatio and clientRatio does not change the value
        // - swapping width and height of either ratio (transpose) also preserves the value
        const ratioDiff = Math.abs(Math.log(imgRatio / clientRatio))

        // Use smartcrop when the cropped portion exceeds roughly 22% relative to the visible area
        // Computed as: exp(ratioDiff) - 1
        if (ratioDiff > 0.2) {
          const result = await smartcrop.crop(img, {
            width: img.clientWidth,
            height: img.clientHeight
          })

          const crop = result.topCrop

          // The meaning of objectPosition is: the point at (u%, v%) in the source image
          // aligns with the point at (u%, v%) in the display container.
          // Therefore, the following calculation is based on the equations:
          // crop.x + crop.width * u = img.naturalWidth * u
          // crop.y + crop.height * v = img.naturalHeight * v
          let u = (crop.x / (img.naturalWidth - crop.width)) * 100
          let v = (crop.y / (img.naturalHeight - crop.height)) * 100
          u = u >= 0 && u <= 100 ? u : 50
          v = v >= 0 && v <= 100 ? v : 50

          if (img === imgRef.current) setObjectPosition(`${u}% ${v}%`)
        }
      } catch (err) {
        console.error('smartcrop error:', err)
      }
    }
  }

  return (
    <div className={cn('relative overflow-hidden', className)}>
      {!isLoaded && (
        <div className={cn('absolute inset-0 ', className?.includes('rounded') && 'rounded-lg')} />
      )}

      <img
        key={attachmentUrl}
        ref={imgRef}
        src={attachmentUrl}
        className={cn(
          'transition-opacity duration-300',
          shadow && 'shadow-md shadow-black/50',
          flips && '-scale-y-100',
          blur && blurClassMap[blurType],
          className
        )}
        style={{
          objectFit: fit,
          objectPosition
        }}
        decoding={variant ? 'async' : 'auto'}
        onLoad={(e) => {
          setIsLoaded(true)
          smartCrop()
          onUpdated?.(e.currentTarget)
          clearMaskOverlay()
        }}
        onError={(e) => {
          const store = useAttachmentStore.getState()
          const current = store.attachments.game?.[gameId]?.[attachmentId]
          if ((current?.timestamp ?? artworkSession) !== timestamp) return
          // A corrupt thumbnail must not hide a good original in other views.
          if (attachmentUrl !== original) {
            setFailedVariant(attachmentUrl)
            return
          }
          store.setAttachmentError('game', gameId, attachmentId, true)
          setIsLoaded(false)
          onError?.(e)
          clearMaskOverlay()
        }}
        {...imgProps}
      />

      {/*
        Mask Overlay
        -----------------
        Purpose:
          - Prevent NSFW image flash before the image fully loads (usually occurs on the initial program load)

        Notes:
          - Must not depend on any React state or conditional rendering as initial DOM must exist to cover the image
          - Use `maskRef` to control visibility or fade-out after load
          - Only used for the initial mask; not applied continuously for NSFW
            because hover/scale animation may expose edges that cannot be fully blurred
      */}
      {initialMask && (
        <div
          ref={maskRef}
          className={cn('absolute inset-0 bg-transparent backdrop-blur-2xl pointer-events-none')}
        />
      )}
    </div>
  )
}
