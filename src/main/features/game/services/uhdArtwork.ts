import type { GameImageUpscaleOptions } from '@appTypes/utils'
import sharp from 'sharp'

type UhdArtworkKind = 'cover' | 'background'
interface UhdArtworkPlan {
  width: number
  height: number
  options: Required<Pick<GameImageUpscaleOptions, 'model' | 'scale'>>
}

export const UHD_INPUT_PIXEL_LIMIT = 25_000_000
const outputPixelLimit = 25_000_000
const intermediatePixelLimit = 48_000_000

export function shouldUseUhdArtwork({
  hdEnabled,
  uhdEnabled,
  upscaleEnabled,
  optionsOverride
}: {
  hdEnabled: boolean
  uhdEnabled?: boolean
  upscaleEnabled?: boolean
  optionsOverride?: GameImageUpscaleOptions
}): boolean {
  return (
    hdEnabled &&
    uhdEnabled !== false &&
    upscaleEnabled !== false &&
    Object.keys(optionsOverride ?? {}).length === 0
  )
}

export function planUhdArtwork(
  kind: UhdArtworkKind,
  width: number,
  height: number
): UhdArtworkPlan | undefined {
  const pixels = width * height
  if (width < 1 || height < 1 || pixels > UHD_INPUT_PIXEL_LIMIT) return undefined

  const scale = Math.max(2400 / height, kind === 'background' ? 3840 / width : 1)
  if (scale <= 1) return undefined

  const targetWidth = Math.ceil(width * scale)
  const targetHeight = Math.ceil(height * scale)
  if (targetWidth * targetHeight > outputPixelLimit) return undefined

  // The dedicated anime x4 model is especially useful for low-resolution originals.
  const useAnimeX4 = (pixels <= 1_420_000 || scale > 2.75) && pixels * 16 <= intermediatePixelLimit
  const factor = useAnimeX4 ? 4 : scale <= 2.15 ? 2 : Math.min(Math.ceil(scale), 4)
  if (pixels * factor * factor > intermediatePixelLimit) return undefined

  return {
    width: targetWidth,
    height: targetHeight,
    options: {
      model: useAnimeX4 ? 'realesrgan-x4plus-anime' : 'realesr-animevideov3',
      scale: factor
    }
  }
}

export async function tryUpscaleUhdArtwork(
  source: Buffer,
  kind: UhdArtworkKind,
  upscale: (source: Buffer, options: GameImageUpscaleOptions) => Promise<Buffer>,
  onError: (error: unknown) => void
): Promise<Buffer> {
  try {
    const input = sharp(source, { limitInputPixels: UHD_INPUT_PIXEL_LIMIT })
    const { width, height, pages } = await input.metadata()
    if (!width || !height || (pages ?? 1) > 1) return source

    const plan = planUhdArtwork(kind, width, height)
    if (!plan) return source

    const enhanced = await upscale(source, plan.options)
    const image = sharp(enhanced, { limitInputPixels: intermediatePixelLimit })
    const metadata = await image.metadata()
    if (
      metadata.width !== width * plan.options.scale ||
      metadata.height !== height * plan.options.scale ||
      (metadata.pages ?? 1) > 1
    ) {
      throw new Error('Upscaler returned unexpected image dimensions')
    }

    // Retain the original aspect ratio. The database converts this PNG to WebP once.
    return await image
      .resize(plan.width, plan.height, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
      .png({ compressionLevel: 1 })
      .toBuffer()
  } catch (error) {
    onError(error)
    return source
  }
}
