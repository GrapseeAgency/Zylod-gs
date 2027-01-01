import {NextRequest} from "next/server"
import {creditUnavailable} from "@/lib/trade-credit-disclosure"
export const GET=(req:NextRequest)=>creditUnavailable(req,"score")
