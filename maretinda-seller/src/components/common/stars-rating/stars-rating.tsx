import { Star, StarSolid } from "@medusajs/icons"

export const StarsRating = ({ rate }: { rate: number }) => {
  return (
    <div className="flex gap-1">
      {/* Iterator .map() (Array(5).keys().map) crashes on Safari before 18.4 */}
      {Array.from({ length: 5 }, (_, key) =>
        key < rate ? <StarSolid key={key} /> : <Star key={key} />
      )}
    </div>
  )
}
