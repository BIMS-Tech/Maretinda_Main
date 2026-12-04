import imagesConverter from "./images-conventer"
import { HttpTypes } from "@medusajs/types"

// A list in gives a list out; one product in gives that product (or null)
export default function productsImagesFormatter(products: HttpTypes.AdminProduct[]): HttpTypes.AdminProduct[]
export default function productsImagesFormatter(
  products: HttpTypes.AdminProduct | undefined
): HttpTypes.AdminProduct | null
export default function productsImagesFormatter(
  products: HttpTypes.AdminProduct[] | HttpTypes.AdminProduct | undefined
): HttpTypes.AdminProduct[] | HttpTypes.AdminProduct | null {
  if (!products) return null

  if (Array.isArray(products)) {
    return products.map((product: HttpTypes.AdminProduct) => ({
      ...product,
      thumbnail: imagesConverter(product.thumbnail || ""),
      images: product.images?.map((image: any) => ({
        ...image,
        url: imagesConverter(image.url || ""),
      })),
    })) as HttpTypes.AdminProduct[]
  }

  return ({
    ...products,
    thumbnail: imagesConverter(products.thumbnail || ""),
    images: products.images?.map((image: any) => ({
      ...image,
      url: imagesConverter(image.url || ""),
    })),
  }) as HttpTypes.AdminProduct
}
