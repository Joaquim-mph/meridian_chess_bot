#include "search.hpp"
#include "eval.hpp"
#include "kpk.hpp"
#include <cmath>
#include <thread>

namespace chess {
namespace {
using eval::aggressive;
using eval::endings;
using eval::modern;
constexpr int Undefined=32001;
int context(const Board &b,Move m) { return b.squares[from(m)]*64 + to(m); }
int encode(int score,int ply) {
    return score>=MateBound ? score+ply : score<=-MateBound ? score-ply : score;
}
const auto reductions=[] {
    std::array<std::array<int,256>,MaxPly> table{};
    for (int d=1;d<MaxPly;++d)
        for (int n=1;n<256;++n)
            table[d][n]=int(100*((aggressive ? 0.78 : 0.65)+std::log(d)*std::log(n)/(aggressive ? 1.95 : 2.15)));
    return table;
}();
void update(int16_t &entry,int bonus) {
    entry += bonus-entry*std::abs(bonus)/16384;
}

// Improve quiet ordering before the histories have much evidence. Moving
// an attacked major piece out of a minor piece's reach often saves a tempo.
struct Danger {
    Bits map[7]{};
    explicit Danger(const Board &b,bool needed) {
        if (!needed) return;
        int c=1-b.side;
        Bits danger=pawnAttacks(c,b.pieces(c,Pawn));
        map[Knight]=map[Bishop]=danger;
        for (int k=Knight;k<=Rook;++k) {
            Bits pieces=b.pieces(c,k);
            while (pieces) danger |= attacks(k,pop(pieces),b.all());
            if (k==Bishop) map[Rook]=danger;
        }
        map[Queen]=danger;
    }
    int bonus(const Board &b,Move m) const {
        int k=kind(b.squares[from(m)]);
        int diff=int(bool(map[k]&bit(from(m)))) - int(bool(map[k]&bit(to(m))));
        return (k==Queen ? 15000 : k==Rook ? 11000 : 7000)*diff;
    }
};

// A piece not aligned with its king cannot expose a slider by moving.
// Common fast path for ruling out stalemate outside check.
bool mobile(const Board &b) {
    int s=b.king(b.side);
    Bits free=b.sides[b.side] & ~(rook(s,0)|bishop(s,0));
    Bits pawns=free & b.types[Pawn];
    if ((b.side ? pawns>>8 : pawns<<8) & ~b.all()) return true;
    Bits knights=free & b.types[Knight];
    while (knights) if (T.knight[pop(knights)] & ~b.sides[b.side]) return true;
    return b.hasMove();
}
}

// Thresholded swap-off. Recompute the two sliding lines as attackers leave
// their squares. A king may only recapture on an undefended square.
bool see(const Board &b,Move m,int threshold) {
    if (flag(m)==Castle) return threshold<=0;
    int t=to(m), s=from(m);
    int gain=value[b.victim(m)]-threshold;
    if (promo(m)) gain+=value[promo(m)]-value[Pawn];
    if (gain<0) return false;
    int balance=value[promo(m) ? promo(m) : kind(b.squares[s])]-gain;
    if (balance<=0) return true;
    Bits occ=b.all() & ~bit(s) & ~bit(t);
    if (flag(m)==EnPassant) occ &= ~bit(t-push(b.side));
    Bits fixed=(T.pawn[White][t]&b.pieces(Black,Pawn)) | (T.pawn[Black][t]&b.pieces(White,Pawn))
              | (T.knight[t]&b.types[Knight]) | (T.king[t]&b.types[King]);
    auto attackers=[&]() {
        return occ & (fixed | (bishop(t,occ)&(b.types[Bishop]|b.types[Queen]))
                            | (rook(t,occ)&(b.types[Rook]|b.types[Queen])));
    };
    int side=1-b.side;
    while (true) {
        Bits potential=attackers() & b.sides[side];
        if (!potential) break;
        int k=Pawn;
        while (!(potential & b.types[k])) ++k;
        occ ^= bit(first(potential & b.types[k]));
        if (k==King && (attackers() & b.sides[1-side])) break;
        side ^= 1;
        balance=value[k]-balance;
        if (balance < (side==b.side ? 0 : 1)) break;
    }
    return side!=b.side;
}

Search::Search(int id,std::shared_ptr<Table> shared)
    : tt(std::move(shared)),workerId(id),hist(std::make_unique<History>()) {}
Search::Search(int mb) : Search(0,std::make_shared<Table>()) {
    resize(mb);
    (void)kpk(); // Build before the first timed search.
}
void Search::resize(int mb) {
    size_t n=size_t(std::clamp(mb,1,1024))*1024*1024/sizeof(Cluster);
    std::vector<Cluster>(std::bit_floor(n)).swap(tt->data);
}
void Search::setThreads(int n) {
    helpers.clear();
    for (int i=1;i<std::clamp(n,1,16);++i)
        helpers.emplace_back(new Search(i,tt));
}
void Search::clear() {
    if (!workerId) std::fill(tt->data.begin(),tt->data.end(),Cluster{});
    for (auto &h : helpers) h->clear();
    hist=std::make_unique<History>();
    generation=0;
}
// Workers share only the TT. Copy a complete entry under the lock, then
// release it before recursing. Never dereference the replacement pointer
// outside the same stripe. Single-thread searches need no synchronization.
std::unique_lock<std::mutex> Search::guard(Bits key) {
    if (!parallel) return {};
    return std::unique_lock(tt->locks[key & (tt->locks.size()-1)]);
}
Search::Entry *Search::probe(Bits key,Entry &snapshot) {
    auto lock=guard(key);
    auto &slots=tt->data[key & (tt->data.size()-1)].slot;
    Entry *choice=slots;
    int worst=1000;
    for (Entry &e : slots) {
        if (e.key==key || !e.bound()) { choice=&e; break; }
        int priority=e.depth + (e.bound()==Exact)*3 - ((generation-e.stamp)&252);
        if (priority<worst) { choice=&e; worst=priority; }
    }
    snapshot=*choice;
    return choice;
}
void Search::save(Entry *e,Bits key,Move move,int score,int eval,int depth,int bound,int ply) {
    auto lock=guard(key);
    if (e->key==key) {
        if (!move || (modern && bound==Upper && e->move)) move=e->move;
        if (e->depth>depth+4 && bound!=Exact && (e->stamp&252)==generation) return;
    }
    *e={key,move,int16_t(encode(score,ply)),int16_t(eval),uint8_t(depth),uint8_t(generation|bound)};
}
int64_t Search::elapsed() const {
    return std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now()-start).count();
}
bool Search::draw(const Board &b,int ply) {
    if (b.halfmove>=100) return !b.check() || b.hasMove();
    if (b.insufficient()) return true;
    int i=rootIndex+ply, prior=0;
    // Only a cycle inside this search can be scored on the first repeat.
    for (int j=i-4;j>=0 && j>=i-b.halfmove;j-=2)
        if (keys[j]==b.key && (j>=rootIndex || ++prior>=2)) return true;
    return false;
}
int Search::quietScore(const Board &b,Move m,int ply) const {
    int id=context(b,m);
    int score=hist->quiet[b.side][m&4095];
    if (ply && stack[ply-1].context) score+=hist->reply[stack[ply-1].context][id];
    if (ply>1 && stack[ply-2].context) score+=hist->reply[stack[ply-2].context][id]/2;
    if (modern) {
        score+=2*hist->gain[id];
        if (ply>=4) score+=hist->reply[stack[ply-4].context][id]/2;
    }
    return score;
}
void Search::reward(const Board &b,Move best,int ply,int depth,int nq,int nc) {
    Frame &ss=stack[ply];
    int amount=std::min(2300,32*depth*depth+120*depth);
    if (b.quiet(best)) {
        if (best!=ss.killers[0]) {
            ss.killers[1]=ss.killers[0];
            ss.killers[0]=best;
        }
        for (int i=0;i<nq;++i) {
            Move m=ss.quiets[i];
            int bonus=(m==best ? amount : -amount);
            update(hist->quiet[b.side][m&4095],bonus);
            for (int j=1;j<=(modern ? 4 : 2) && j<=ply;++j)
                if (j!=3 && stack[ply-j].context)
                    update(hist->reply[stack[ply-j].context][context(b,m)],bonus);
        }
    }
    for (int i=0;i<nc;++i) {
        Move m=ss.captures[i];
        update(hist->capture[context(b,m)][b.victim(m)],m==best ? amount : -amount);
    }
}

// Defer scoring until a stage is actually reached. Keep the full list
// in the frame so the hash move can be checked against generated moves.
struct Search::Picker {
    Search &search;
    const Board &b;
    Frame &ss;
    int ply;
    Move hash;
    Danger danger;
    int i=0, order=0;
    bool tactical, filtered=false;
    int firstScored=0;

    Picker(Search &search,const Board &b,int ply,Move hash,Move exclude,bool q,bool inCheck)
        : search(search),b(b),ss(search.stack[ply]),ply(ply),hash(hash),danger(b,false) {
        ss.moves=modern && inCheck ? b.evasions() : b.generate(q && !inCheck);
        tactical=q && !inCheck;
        if (modern && hash && hash!=exclude) {
            for (int j=0;j<ss.moves.size;++j) if (ss.moves.list[j]==hash) {
                std::swap(ss.moves.list[0],ss.moves.list[j]);
                ss.order[0]=10000000;
                firstScored=1;
                break;
            }
        }
    }

    void scoreMoves() {
        danger=Danger(b,aggressive && !tactical);
        for (int j=i;j<ss.moves.size;++j) {
            Move m=ss.moves.list[j];
            if (m==hash) ss.order[j]=10000000;
            else if (!b.quiet(m)) {
                int gain=value[b.victim(m)]+value[promo(m)];
                ss.order[j]=(see(b,m,-60) ? 1000000 : -1000000) + gain*32
                    -kind(b.squares[from(m)]) + search.hist->capture[context(b,m)][b.victim(m)];
            } else if (m==ss.killers[0] || m==ss.killers[1]) {
                ss.order[j]=m==ss.killers[0] ? 90000 : 80000;
            } else ss.order[j]=search.quietScore(b,m,ply)+danger.bonus(b,m);
        }
    }

    void skipQuiets() {
        Board::Checks checks(b);
        int kept=i;
        for (int j=i;j<ss.moves.size;++j) {
            Move m=ss.moves.list[j];
            if (!b.quiet(m) || checks.possible(b,m)) {
                ss.moves.list[kept]=m;
                ss.order[kept++]=ss.order[j];
            }
        }
        filtered=true;
        ss.moves.size=kept;
    }

    Move next(bool late) {
        if (i==ss.moves.size) return 0;
        if (i==firstScored) scoreMoves();
        if (modern && late && !filtered) skipQuiets();
        if (i==ss.moves.size) return 0;
        int pick=i;
        if (i>=firstScored)
            for (int j=i+1;j<ss.moves.size;++j) if (ss.order[j]>ss.order[pick]) pick=j;
        Move m=ss.moves.list[pick];
        order=ss.order[pick];
        ss.order[pick]=ss.order[i];
        ss.moves.list[pick]=ss.moves.list[i];
        ++i;
        return m;
    }
};

int Search::search(const Board &b,int ply,int depth,int alpha,int beta,bool allowNull,Move exclude) {
    Frame &ss=stack[ply];
    ss.length=0;
    if (nodes>=limits.nodes || stop.load(std::memory_order_relaxed) ||
        (!(nodes&511) && limits.hardMs && elapsed()>=limits.hardMs)) {
        aborted=true;
        return 0;
    }
    ++nodes;
    if (workerId && !(nodes&1023)) visited.store(nodes,std::memory_order_relaxed);
    seldepth=std::max(seldepth,ply);
    if (ply && draw(b,ply)) return 0;
    if (endings && ply && b.types[Pawn] && count(b.all())==3) {
        int distance=kpk().lookup(b);
        if (!distance) return 0;
        if (distance==1) return ply-Mate;
        return b.pieces(b.side,Pawn) ? 750-distance : distance-750;
    }
    if (ply>=MaxPly-1) return eval::evaluate(b,&pawnCache);
    keys[rootIndex+ply]=b.key;
    alpha=std::max(alpha,-Mate+ply);
    beta=std::min(beta,Mate-ply-1);
    if (alpha>=beta) return alpha;
    int original=alpha;
    bool pv=beta-alpha>1, inCheck=b.check();
    bool q=depth<=0;
    depth=std::max(0,depth);

    Entry tt;
    Entry *slot=probe(b.key,tt);
    bool hit=tt.key==b.key && tt.bound();
    Move hash=hit ? tt.move : 0;
    int tscore=encode(tt.score,-ply);
    if (!exclude && hit && !pv && tt.depth>=depth && b.halfmove<90 &&
        (tt.bound() & (tscore>=beta ? Lower : Upper))) {
        if (modern && depth>0 && tscore>=beta && hash && b.quiet(hash)) {
            ss.quiets[0]=hash;
            reward(b,hash,ply,depth,1,0);
        }
        return tscore;
    }

    if (q && !inCheck && !mobile(b)) return 0;
    int raw=inCheck ? Undefined : hit && tt.eval!=Undefined ? tt.eval : eval::evaluate(b,&pawnCache);
    auto &error=hist->error[b.side][b.pawns&16383];
    // Separate residuals for non-pawn placement, the minor-piece
    // footprint and the last two moves. Zero context denotes a null move.
    auto index=[](Bits bits) { return (bits*0x9e3779b97f4a7c15ULL)>>50; };
    auto &placement=hist->placement[b.side][index(b.key^b.pawns)];
    auto &minor=hist->minor[b.side][index(b.types[Knight]|b.types[Bishop])];
    int prev=ply ? stack[ply-1].context : 0;
    int prev2=ply>1 ? stack[ply-2].context : 0;
    auto &sequence=hist->sequence[prev2][prev];
    ss.eval=inCheck ? Undefined : raw+(modern ?
        (2*error+placement+minor+(prev && prev2 ? 2*sequence : 0))/320 : error/128);
    if (modern && !exclude && !q && !inCheck && ply && stack[ply-1].quiet && stack[ply-1].eval!=Undefined) {
        // Scores have opposite perspectives. Add two typical tempo
        // bonuses to estimate what the preceding quiet move gained.
        int improvement=std::clamp(28-ss.eval-stack[ply-1].eval,-120,120);
        auto &gain=hist->gain[prev];
        gain+=(improvement*32-gain)/8;
    }
    int estimate=ss.eval;
    if (!inCheck && hit && std::abs(tscore)<MateBound &&
        (tt.bound() & (tscore>estimate ? Lower : Upper))) estimate=tscore;
    bool improving=!inCheck && ply>=2 && stack[ply-2].eval!=Undefined && ss.eval>stack[ply-2].eval;
    int best=-Inf;
    Move bestMove=0;

    if (q) {
        if (!inCheck) {
            best=ss.eval;
            if (best>=beta) {
                if (aggressive && !hit) save(slot,b.key,0,best,raw,0,Lower,ply);
                return best;
            }
            alpha=std::max(alpha,best);
        }
    } else {
        if (depth>=(aggressive ? 4 : 5) && !hash && !inCheck) --depth;
        if (!exclude && !pv && !inCheck && std::abs(beta)<MateBound) {
            if (aggressive && depth<=3 && estimate+220*depth<alpha) {
                int razor=search(b,ply,0,alpha,beta,false);
                if (aborted || razor<=alpha) return razor;
            }
            if (depth<=7 && estimate-(modern ? 65 : aggressive ? 76 : 85)*depth+(modern ? 65 : 45)*improving>=beta)
                return mobile(b) ? (estimate+beta)/2 : 0;
            if (allowNull && depth>=3 && estimate>=beta && ss.eval>=beta-60 &&
                (b.sides[b.side] & ~(b.types[Pawn] | b.types[King]))) {
                Board next=b;
                next.pass();
                ss.context=0;
                ss.quiet=false;
                int reduction=(aggressive ? 4 : 3)+depth/4+std::min(3,(estimate-beta)/(aggressive ? 190 : 180));
                int score=-search(next,ply+1,depth-reduction,-beta,1-beta,false);
                if (aborted) return 0;
                if (score>=beta) return mobile(b) ? (score>=MateBound ? beta : score) : 0;
            }
        }
    }

    // Test a deep hash lower bound against every alternative at half
    // depth. Do this before generating moves: the verification search uses
    // the same frame and must not publish a restricted TT result.
    bool singular=false;
    if (endings && !exclude && ply && depth>=6 && hash && (tt.bound()&Lower) && tt.depth>=depth-3
        && std::abs(tscore)<MateBound && ply<2*depth+8) {
        int margin=tscore-3*depth;
        int other=search(b,ply,(depth-1)/2,margin-1,margin,false,hash);
        if (aborted) return 0;
        singular=other<margin;
        ss.length=0;
    }

    Picker picker(*this,b,ply,hash,exclude,q,inCheck);
    int played=0,nq=0,nc=0;
    int quietLimit=((modern ? 3 : 4)+depth*depth)/(improving || pv ? 1 : 2);
    for (;;) {
        bool selective=played && (!pv || (modern && ply && played>=3)) && !q && !inCheck && best>-MateBound;
        bool late=selective && depth<=6 && nq>=quietLimit;
        Move m=picker.next(late);
        if (!m) break;
        int order=picker.order;
        if (m==exclude) continue;
        bool quiet=b.quiet(m);
        if (q && !inCheck && !promo(m)) {
            if (best+value[b.victim(m)]+(endings ? 245 : 210)<alpha && (!pv || !endings)) continue;
            if (order< -500000 || (m==hash && !see(b,m,-60))) {
                // Avoid throwing away checking sacrifices on the PV.
                if (!pv || !endings) continue;
                Board sacrifice=b;
                if (!sacrifice.play(m) || !sacrifice.check()) continue;
            }
        }
        Board next=b;
        if (!next.play(m)) continue;
        bool check=next.check();
        int history=quiet && played && !q ? quietScore(b,m,ply)+picker.danger.bonus(b,m)/2 : 0;
        if (selective && !check && !promo(m)) {
            // Estimate how much depth a late move would actually get.
            int effective=modern ? std::max(0,depth-reductions[depth][played+1]/100+pv) : depth;
            if (quiet) {
                if (late) continue;
                if (modern && effective<=3 && history < -2800*(effective+1)) continue;
                if (effective<=5 && ss.eval+(modern ? 115 : 85)+105*effective+history/80<alpha) continue;
                if (effective<=5 && !see(b,m,modern ? -55*(effective+1) : -65*depth)) continue;
            } else if (depth<=5 && order<0 && !see(b,m,-24*depth*depth)) continue;
        }
        if (quiet) ss.quiets[nq++]=m;
        else ss.captures[nc++]=m;
        ss.context=context(b,m);
        ss.quiet=quiet;
        bool recapture=endings && pv && !quiet && ply && (stack[ply-1].context&63)==to(m) && depth<=5;
        int extension=(!q && ((m==hash && singular) || recapture ||
                              (check && (depth<7 || see(b,m,0))))) ? 1 : 0;
        int childDepth=q ? 0 : depth-1+extension;
        int score;
        if (!played || q) {
            score=-search(next,ply+1,childDepth,-beta,-alpha,true);
        } else {
            int reduce=0;
            if (depth>=3 && played>=1+pv && !check && (quiet || order<0 || (modern && !pv && played>=3 && !promo(m)))) {
                int adjustment=reductions[depth][played+1]-80*pv+45*!improving
                              -65*inCheck-60*(order>=80000)-history/100;
                if (modern) {
                    adjustment+=35+35*(!pv && hash && !b.quiet(hash)) - history/160;
                    if (!quiet) adjustment-=order<0 ? 80 : 180;
                } else if (!quiet) adjustment-=80;
                reduce=std::clamp(adjustment/100,0,childDepth-1);
            }
            score=-search(next,ply+1,childDepth-reduce,-alpha-1,-alpha,true);
            if (reduce && score>alpha && !aborted) {
                if (modern && !pv && score>best+65+childDepth*2) ++childDepth;
                score=-search(next,ply+1,childDepth,-alpha-1,-alpha,true);
            }
            if (pv && score>alpha && score<beta && !aborted)
                score=-search(next,ply+1,childDepth,-beta,-alpha,true);
        }
        if (aborted) return 0;
        ++played;
        if (score>best) {
            best=score;
            bestMove=m;
            if (score>alpha) {
                alpha=score;
                if (pv) {
                    ss.pvScore=score;
                    ss.pv[0]=m;
                    ss.length=1+stack[ply+1].length;
                    std::copy_n(stack[ply+1].pv,ss.length-1,ss.pv+1);
                }
                if (alpha>=beta) {
                    if (!q) reward(b,m,ply,depth,nq,nc);
                    break;
                }
            }
        }
    }
    if (exclude) return best;
    if (!played && (!q || inCheck)) return inCheck ? ply-Mate : 0;
    int bound=best>=beta ? Lower : best<=original ? Upper : Exact;
    if (!q && !inCheck && (!bestMove || b.quiet(bestMove)) && std::abs(best)<MateBound &&
        (bound==Exact || (bound==Lower ? best>ss.eval : best<ss.eval))) {
        int delta=std::clamp(best-ss.eval,-200,200);
        int bonus=std::clamp(delta*depth,-1600,1600);
        update(error,bonus);
        if (modern) {
            update(placement,bonus);
            update(minor,bonus);
            if (prev && prev2) update(sequence,bonus);
        }
    }
    save(slot,b.key,bestMove,best,raw,depth,bound,ply);
    return best;
}

Result Search::think(const Board &b,const std::vector<Bits> &previous,Limits budget,Report report) {
    // A fixed node budget is deliberately deterministic. For time and depth
    // searches helpers explore alternative trees to populate the shared TT.
    parallel=!helpers.empty() && budget.nodes==UINT64_MAX;
    if (!parallel) return iterate(b,previous,budget,report);
    std::vector<std::thread> threads;
    for (auto &h : helpers) {
        h->generation=generation;
        h->visited=0;
        h->stop=false;
        h->parallel=true;
        threads.emplace_back([&,worker=h.get()] {
            worker->iterate(b,previous,budget,{});
        });
    }
    auto result=iterate(b,previous,budget,report);
    for (auto &h : helpers) h->stop=true;
    for (auto &t : threads) t.join();
    for (auto &h : helpers) result.nodes+=h->nodes;
    result.ms=elapsed();
    return result;
}
uint64_t Search::allNodes() const {
    uint64_t total=nodes;
    if (parallel)
        for (auto &h : helpers) total+=h->visited.load(std::memory_order_relaxed);
    return total;
}
Result Search::iterate(const Board &b,const std::vector<Bits> &previous,Limits budget,const Report &report) {
    limits=budget;
    start=Clock::now();
    aborted=false;
    nodes=seldepth=0;
    generation+=4;
    keys=previous;
    rootIndex=int(keys.size());
    keys.resize(rootIndex+MaxPly);
    for (auto &s : stack) s.killers[0]=s.killers[1]=0;
    Result result;
    int legal=0;
    for (Move m : b.generate()) if (Board(b).play(m)) { ++legal; result.move=m; }
    if (!legal) {
        result.score=b.check() ? -Mate : 0;
        return result;
    }
    if (draw(b,0)) return result;
    // Age the main history between turns, retaining recent evidence.
    if (aggressive) {
        for (auto &side : hist->quiet)
            for (auto &entry : side) entry/=2;
    }
    int stable=0;
    for (int d=1+workerId%3;d<=std::min(limits.depth,MaxPly-2);++d) {
        // Stagger helper depths and windows to diversify the search.
        if (workerId && d>4 && (d+workerId)%4==0) continue;
        int window=d>=5 ? 27+workerId*2 : Inf;
        int alpha=std::max(-Inf,result.score-window),beta=std::min(Inf,result.score+window);
        int score;
        while (true) {
            score=search(b,0,d,alpha,beta,true);
            if (aborted || (score>alpha && score<beta)) break;
            if (score<=alpha) alpha=std::max(-Inf,score-window);
            else beta=std::min(Inf,score+window);
            window=std::min(Inf,window*2);
        }
        if (aborted) {
            // A new root move that beat alpha has completed a full window
            // search even if time expired on a subsequent sibling.
            if (endings && stack[0].length && d>=4) {
                result.move=stack[0].pv[0];
                result.score=stack[0].pvScore;
                result.pv.assign(stack[0].pv,stack[0].pv+stack[0].length);
            }
            break;
        }
        if (!stack[0].length) break;
        result.pv.assign(stack[0].pv,stack[0].pv+stack[0].length);
        stable=(result.move==result.pv.front()) ? stable+1 : 0;
        bool drop=result.score-score>35;
        result.move=result.pv.front();
        result.depth=d;
        result.seldepth=seldepth;
        result.score=score;
        result.nodes=allNodes();
        result.ms=elapsed();
        if (report) report(result);
        if (std::abs(score)>=MateBound && Mate-std::abs(score)<=d) break;
        if (limits.softMs && (legal==1 || result.ms*100>=limits.softMs*(drop ? 160 : stable>=4 ? 72 : 115))) break;
    }
    result.nodes=nodes;
    result.ms=elapsed();
    return result;
}
} // namespace chess
