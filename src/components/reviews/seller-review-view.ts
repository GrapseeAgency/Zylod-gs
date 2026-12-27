export type SellerReviewRow={
  id:string;kind:'product'|'store';supplierId?:string;productId:string|null;productName:string|null
  productThumbnail?:string|null;rating:number;comment:string|null;verifiedPurchase:boolean
  createdAt:string;buyerName:string;replyCount:number|null
}
export type SellerReviewSummary={averageRating:number;totalReviews:number;storeAverageRating:number;storeTotalReviews:number;displayedCount?:number;listScope?:string}
export type SellerReviewPagination={page:number;limit:number;total:number;totalPages:number;hasMore?:boolean;nextCursor?:string|null}
