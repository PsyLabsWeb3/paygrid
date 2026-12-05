import { BrifunaError, type Brand, type Order, type OrderStore } from "../../brifuna/types.js";
export class MemoryOrders implements OrderStore {
  brands = new Map<string,Brand>(); orders = new Map<string,Order>(); replays = new Set<string>();
  refunds = new Map<string,string>();
  async brand(owner:string){return structuredClone(this.brands.get(owner)??null);}
  async saveBrand(brand:Brand){this.brands.set(brand.ownerId,structuredClone(brand));return brand;}
  async create(order:Order){this.orders.set(order.id,structuredClone(order));return structuredClone(order);}
  async get(id:string){return structuredClone(this.orders.get(id)??null);}
  async list(owner:string){return structuredClone([...this.orders.values()].filter(o=>o.ownerId===owner));}
  async save(order:Order,version:number){
    if(this.orders.get(order.id)?.version!==version)throw new BrifunaError(409,"VERSION_CONFLICT","Conflict");
    const next=structuredClone({...order,version:version+1,updatedAt:new Date().toISOString()});
    this.orders.set(order.id,next);return structuredClone(next);
  }
  async reserve(order:Order,version:number,balance:number){
    const reserved=[...this.orders.values()].filter(o=>o.id!==order.id&&(
      ["payment_pending","generating"].includes(o.state)||
      ["quoted","approved","authorized"].includes(o.state)&&Date.parse(o.quote!.expiresAt)>Date.now()))
      .reduce((n,o)=>n+(o.quote?.credits??0),0);
    if(reserved+order.quote!.credits>balance)throw new BrifunaError(409,"INSUFFICIENT_CREDITS","No credits");
    return this.save(order,version);
  }
  async recoverable(){return structuredClone([...this.orders.values()].filter(o=>["payment_pending","generating"].includes(o.state)));}
  async consumeReplay(hash:string){if(this.replays.has(hash))return false;this.replays.add(hash);return true;}
  async refund(order:Order){if(!["partial","failed"].includes(order.state))return;const n=order.items.filter(i=>i.state==="failed").reduce((s,i)=>s+BigInt(i.refundableAtomic??"0"),0n);if(n)this.refunds.set(order.id,n.toString());}
  async health(){}
}
