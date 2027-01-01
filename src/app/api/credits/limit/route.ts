import {NextRequest} from "next/server"
import {creditUnavailable} from "@/lib/trade-credit-disclosure"
export const GET=(req:NextRequest)=>creditUnavailable(req,"limit")
export const POST=GET // An increase request is not accepted; no request body is collected.
