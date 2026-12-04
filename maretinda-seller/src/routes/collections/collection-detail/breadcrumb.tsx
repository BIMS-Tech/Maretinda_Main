import { HttpTypes } from "@medusajs/types"
import { UIMatch } from "react-router-dom"
import { useCollection } from "../../../hooks/api"

type CollectionDetailBreadcrumbProps = UIMatch<{
  product_collection: HttpTypes.AdminCollection
}>

export const CollectionDetailBreadcrumb = (
  props: CollectionDetailBreadcrumbProps
) => {
  const { id } = props.params || {}

  // The vendor route answers { product_collection }; reading `collection` showed nothing
  const { product_collection: collection } = useCollection(id!, {
    initialData: props.data,
    enabled: Boolean(id),
  })

  if (!collection) {
    return null
  }

  return <span>{collection.title}</span>
}
