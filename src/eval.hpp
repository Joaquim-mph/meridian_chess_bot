#pragma once
#include "board.hpp"

namespace chess::eval {
// The make variants target reproduces the development matches. In a
// normal build the compiler removes all branches for older revisions.
#ifdef MERIDIAN_REVISION
constexpr int revision=MERIDIAN_REVISION;
#else
constexpr int revision=4;
#endif
constexpr bool endings=revision>=2;
constexpr bool aggressive=revision>=3;
constexpr bool modern=revision>=4;
// Identical feature extraction for the optimizer and the playing engine.
// A square table folds the files about the centre, except for pawns
// (oriented with the friendly king on the right).
enum Feature {
    Material, Pst=Material+7, PawnPst=Pst+5*32,
    Mobility=PawnPst+64, Trapped=Mobility+7, Ring=Trapped+7,
    Checks=Ring+7, Space=Checks+7, BishopPair, BadBishop, Outpost, MinorBehind,
    RookSemi, RookOpen, Seventh, WeakPawns, LooseMinor, LooseRook, PawnThreat,
    MinorThreat, RookThreat, PushThreat, KingPressure, KingAir, Shelter, Storm,
    HalfOpenKing, OpenKing, Doubled, Isolated, Backward, Blocked, Support,
    Phalanx=Support+8, Passed=Phalanx+8, Free=Passed+8,
    FriendlyKing=Free+8, EnemyKing, ProtectedPasser, Tempo, LegacyN,
    WeakRing=LegacyN, Contact, SafeCheck, DefendedCheck, Hanging, KingThreat,
    SafePasser, Runway, Unstoppable, ConnectedPasser, Outside, PawnDistance,
    RookBehind, PawnLever, DoubledIsolated, BishopCenter, KnightPawns, RookPawns,
    MobilityCurve, N=MobilityCurve+7*8
};

struct Score {
    int mg, eg;
    constexpr Score operator+(Score b) const { return {mg+b.mg,eg+b.eg}; }
    constexpr Score operator-(Score b) const { return {mg-b.mg,eg-b.eg}; }
    constexpr Score operator*(int n) const { return {mg*n,eg*n}; }
    constexpr void operator+=(Score b) { *this=*this+b; }
};

// Starting priors, also used as the control for evaluation experiments.
constexpr auto priors() {
    std::array<Score,N> w{};
    w[Tempo]={18,9};
    w[Material+Pawn]={95,120};
    w[Material+Knight]={330,325};
    w[Material+Bishop]={340,340};
    w[Material+Rook]={485,535};
    w[Material+Queen]={975,980};
    for (int s=0; s<64; ++s) {
        int f=file(s), r=rank(s), x=std::min(f,7-f), y=std::min(r,7-r);
        int center=x+y-4, i=r*4+x;
        w[PawnPst+s] = {x*5+r*3-14, r*5-18};
        w[Pst+i] = {center*12-12*(r==0),center*9};
        w[Pst+32+i] = {center*5-12*(r==0),center*6};
        w[Pst+64+i] = {r*3-8,center*2};
        w[Pst+96+i] = {center*2-4*r,center*6};
        w[Pst+128+i] = {-x*10-r*14+20,center*13};
        w[Support+r]={5+3*r,5+3*r};
        w[Phalanx+r]={3*r,3*r};
        w[Passed+r]={r*r,2*r*r};
        w[Free+r]={r*r/2,r*r};
    }
    w[Mobility+Knight]={4,4};
    w[Mobility+Bishop]={5,5};
    w[Mobility+Rook]={2,4};
    w[Mobility+Queen]={1,2};
    for (int k=Knight;k<=Queen;++k) {
        w[Trapped+k]={-24,-18};
        w[Ring+k]={5,0};
        w[Checks+k]={10,3};
    }
    w[Space]={2,1};
    w[BishopPair]={30,55};
    w[BadBishop]={-3,-4};
    w[Outpost]={22,13};
    w[MinorBehind]={9,5};
    w[RookSemi]={13,6};
    w[RookOpen]={26,10};
    w[Seventh]={15,23};
    w[WeakPawns]={10,16};
    w[LooseMinor]={26,30};
    w[LooseRook]={27,20};
    w[PawnThreat]={45,42};
    w[MinorThreat]={26,25};
    w[RookThreat]={21,17};
    w[PushThreat]={14,11};
    w[KingPressure]={7,0};
    w[KingAir]={-3,0};
    w[Shelter]={15,-1};
    w[Storm]={-12,-3};
    w[HalfOpenKing]={-13,0};
    w[OpenKing]={-24,0};
    w[Doubled]={-13,-18};
    w[Isolated]={-13,-11};
    w[Backward]={-9,-11};
    w[Blocked]={-8,-10};
    w[FriendlyKing]={-2,-7};
    w[EnemyKing]={1,8};
    w[ProtectedPasser]={10,18};
    w[WeakRing]={14,2};
    w[Contact]={24,5};
    w[SafeCheck]={15,5};
    w[DefendedCheck]={7,3};
    w[Hanging]={25,23};
    w[KingThreat]={-3,18};
    w[SafePasser]={3,9};
    w[Runway]={4,12};
    w[Unstoppable]={0,180};
    w[ConnectedPasser]={6,14};
    w[Outside]={-1,6};
    w[PawnDistance]={0,-8};
    w[RookBehind]={10,19};
    w[PawnLever]={4,4};
    w[DoubledIsolated]={-8,-12};
    w[BishopCenter]={7,4};
    w[KnightPawns]={2,4};
    w[RookPawns]={-2,-3};
    return w;
}
#ifdef MERIDIAN_PRIORS
inline constexpr auto weights=priors();
#else
#include "weights.hpp"
constexpr auto combine() {
    auto w=priors();
    for (int i=0;i<LegacyN;++i) {
        // Preserve material ratios and avoid amplifying correlated features.
        int mix=i<Pst ? 1 : i<Mobility ? 5 : 3;
        auto sum=fitted[i]*mix + w[i]*(8-mix);
        w[i]={sum.mg/8,sum.eg/8};
    }
    return w;
}
#ifdef MERIDIAN_FITTED
inline constexpr auto weights=fitted;
#else
#include "distilled.hpp"
inline constexpr auto weights=modern ? distilled : combine();
#endif
#endif

inline int phase(const Board &b) {
    return std::min(24,count(b.types[Knight]|b.types[Bishop]) +
                    2*count(b.types[Rook]) + 4*count(b.types[Queen]));
}
inline Bits front(int c, Bits pawns) {
    if (!c) {
        pawns <<= 8; pawns |= pawns << 8; pawns |= pawns << 16; return pawns | (pawns << 32);
    }
    pawns >>= 8; pawns |= pawns >> 8; pawns |= pawns >> 16; return pawns | (pawns >> 32);
}
inline Bits adjacent(Bits pawns) {
    return ((pawns & ~FileA)>>1) | ((pawns & ~FileH)<<1);
}

struct Map {
    Bits pawns, minor, rook, all, twice, checks=0, queen=0;
    void include(Bits a) {
        twice |= all & a;
        all |= a;
    }
};

template<int C, class Sink>
inline Bits pawnStructure(const Board &b, Sink &sink) {
    auto add = [&](int i,int n=1) { sink(i, C==White ? n : -n); };
    constexpr int D=1-C;
    Bits pawns=b.pieces(C,Pawn), enemy=b.pieces(D,Pawn);
    int king=b.king(C), target=b.king(D);
    Bits theirAttacks=pawnAttacks(D,enemy);
    Bits candidates=0;
    Bits span=front(D,enemy), facing=span | adjacent(span);
    Bits defended=pawnAttacks(C,pawns);
    Bits files=column(king);
    Bits towards=T.ray[king][0].hi;
    if (C==Black) towards=T.ray[king][0].lo;
    Bits shield=(towards|adjacent(towards)) & (T.king[king] | T.king[(king+push(C))&63]);
    add(Shelter,count(shield & pawns));
    add(Storm,count(shield & enemy));
    if (!(files & pawns)) add(files & enemy ? HalfOpenKing : OpenKing);
    add(Material+Pawn,count(pawns));
    Bits ownSpan=front(C,pawns);
    int nearest=7;
    Bits bb=pawns;
    while (bb) {
        int s=pop(bb), r=rank(relative(C,s)), next=s+push(C);
        Bits neighbors=adjacent(column(s));
        add(PawnPst+(relative(C,s) ^ (file(king)<4 ? 7 : 0)));
        bool support=defended & bit(s);
        if (support) add(Support+r);
        if (adjacent(bit(s)) & pawns) add(Phalanx+r);
        if (modern) {
            nearest=std::min(nearest,distance(king,s));
            if (T.pawn[C][s]&enemy) add(PawnLever);
            if (!(neighbors & pawns) && (ownSpan & bit(s))) add(DoubledIsolated);
        }
        if (!(neighbors & pawns)) add(Isolated);
        else if (!(neighbors & (ownSpan | pawns) & (0xffULL<<(rank(s)*8))) &&
                 (bit(next) & theirAttacks)) add(Backward);
        if (bit(next) & enemy) add(Blocked);
        if (ownSpan & bit(s)) add(Doubled);
        if (!(bit(s) & facing) && !(front(D,pawns) & bit(s))) {
            add(Passed+r);
            if (!(bit(next) & theirAttacks)) candidates |= bit(s);
            if (support) add(ProtectedPasser);
            if (r>=3) {
                add(FriendlyKing,distance(king,next)-3);
                add(EnemyKing,distance(target,next)-3);
            }
        }
    }

    if (modern && (pawns|enemy)) {
        bb=enemy;
        while (bb) nearest=std::min(nearest,distance(king,pop(bb)));
        add(PawnDistance,nearest-2);
    }
    return candidates;
}

template<int C, class Sink>
inline Map collect(const Board &b,Sink &sink) {
    auto add = [&](int i,int n=1) { sink(i, C==White ? n : -n); };
    constexpr int D=1-C;
    Bits occ=b.all(), pawns=b.pieces(C,Pawn), enemy=b.pieces(D,Pawn);
    int king=b.king(C), target=b.king(D);
    Bits unsafe=pawnAttacks(D,enemy) | b.sides[C];
    Bits span=front(D,enemy), defended=pawnAttacks(C,pawns);
    Bits ring=T.king[target] | bit(target);
    add(KingAir,count(rook(king,occ) | bishop(king,occ)));
    add(BishopPair,count(b.pieces(C,Bishop))>=2);
    Bits bb;
    Map map{defended,0,0,defended,0};
    map.include(T.king[king]);
    Bits diagonal=bishop(target,occ), straight=rook(target,occ);
    int force=0;
    for (int k=Knight; k<=King; ++k) {
        bb=b.pieces(C,k);
        if (k!=King) add(Material+k,count(bb));
        while (bb) {
            int s=pop(bb), r=rank(relative(C,s));
            add(Pst+32*(k-Knight)+r*4+std::min(file(s),7-file(s)));
            if (k==King) continue;
            Bits a=attacks(k,s,occ), safe=a & ~unsafe;
            map.include(a);
            if (k<=Bishop) {
                map.minor |= a;
                if (r>=3 && r<=5 && (bit(s)&defended) && !(bit(s)&adjacent(span))) add(Outpost);
                if (r<7 && (bit(s+push(C)) & pawns)) add(MinorBehind);
                if (k==Bishop) add(BadBishop,count(pawns & (bit(s)&Dark ? Dark : ~Dark))-3);
            }
            if (k==Rook) {
                map.rook |= a;
                if (!(column(s)&pawns)) add(column(s)&enemy ? RookSemi : RookOpen);
                if (r==6 && rank(relative(C,target))>=6) add(Seventh);
            }
            int mobility=count(safe);
            add(Mobility+k,mobility-(k==Queen ? 10 : k+2));
            add(Trapped+k,mobility<=1);
            if (a & ring) {
                add(Ring+k,count(a & ring));
                force += k==Queen ? 4 : k==Rook ? 3 : 2;
            }
            Bits checks=k==Knight ? T.knight[target] : k==Bishop ? diagonal :
                        k==Rook ? straight : diagonal|straight;
            add(Checks+k,(safe & checks)!=0);
            if (modern) {
                map.checks |= safe & checks;
                if (k==Queen) map.queen=a;
                if (k==Bishop && count(a & 0x1818000000ULL)>=2) add(BishopCenter);
                if (k==Knight) add(KnightPawns,count(pawns)-5);
                if (k==Rook) add(RookPawns,count(pawns)-5);
                add(MobilityCurve+k*8+std::min(7,mobility/(k>=Rook ? 2 : 1)));
            }
        }
    }
    add(KingPressure,std::min(force*force/4,32));
    return map;
}

template<int C,class Sink>
inline void threats(const Board &b,const Map &ours,const Map &theirs,Sink &sink) {
    auto add = [&](int i,Bits squares) { sink(i,(C==White?1:-1)*count(squares)); };
    Bits enemy=b.sides[1-C], heavy=b.types[Rook] | b.types[Queen];
    Bits weak=ours.all & ~theirs.pawns & (~theirs.all | (ours.twice & ~theirs.twice));
    if (modern) {
        Bits ring=T.king[b.king(1-C)];
        Bits fragile=~theirs.twice & ~theirs.pawns & ~theirs.minor;
        add(WeakRing,ring & fragile & ours.all);
        add(Contact,ring & fragile & ours.queen & ours.twice & ~b.sides[C]);
        add(SafeCheck,ours.checks & ~theirs.all);
        add(DefendedCheck,ours.checks & theirs.all & fragile & ours.twice);
        add(Hanging,ours.all & enemy & ~theirs.all & ~b.types[Pawn]);
        add(KingThreat,T.king[b.king(C)] & weak & enemy);
    }
    add(WeakPawns,weak & enemy & b.types[Pawn]);
    add(LooseMinor,weak & enemy & (b.types[Bishop] | b.types[Knight]));
    add(LooseRook,weak & enemy & heavy);
    add(PawnThreat,ours.pawns & enemy & ~(b.types[Pawn] | b.types[King]));
    add(MinorThreat,ours.minor & enemy & heavy);
    add(RookThreat,ours.rook & enemy & b.types[Queen]);
    Bits advance=C==White ? b.pieces(C,Pawn)<<8 : b.pieces(C,Pawn)>>8;
    add(PushThreat,pawnAttacks(C,advance & ~b.all() & ~theirs.pawns) & enemy & ~(b.types[Pawn]|b.types[King]));
    add(Space,ours.all & ~theirs.all & (C==White ? 0x007e7e7e00000000ULL : 0x000000007e7e7e00ULL));
}

// Only terms depending exclusively on pawn locations and the two kings
// can be reused here. A passer's blocker must be checked on every probe.
struct PawnEntry {
    Bits key, candidates;
    uint64_t score;
};
using PawnCache=std::array<PawnEntry,16384>;

template<class Sink>
inline void dynamicFeatures(const Board &b,Sink &sink,Bits candidates) {
    Map white=collect<White>(b,sink), black=collect<Black>(b,sink);
    Bits passers=candidates;
    while (candidates) {
        int s=pop(candidates), c=color(b.squares[s]), r=rank(relative(c,s)), sign=c ? -1 : 1;
        int next=s+push(c);
        if (!b.squares[next]) sink(Free+r,sign);
        if (!modern || r<3) continue;
        auto &us=c ? black : white;
        auto &them=c ? white : black;
        Bits ahead=front(c,bit(s));
        int bonus=(r-2)*sign;
        if (!(them.all & bit(next)) && !b.squares[next]) sink(SafePasser,bonus);
        if (!(ahead & (them.all | b.all()))) sink(Runway,bonus);
        if ((us.pawns|adjacent(passers & b.sides[c])) & bit(s)) sink(ConnectedPasser,bonus);
        if (file(s)==0 || file(s)==7) sink(Outside,bonus);
        if ((rook(s,b.all()) & front(1-c,bit(s)) & b.pieces(c,Rook))) sink(RookBehind,sign);
        if (!(ahead & b.all()) && !(b.sides[1-c] & ~(b.types[Pawn]|b.types[King])) &&
            distance(b.king(1-c),relative(c,56+file(s)))>7-r+(c!=b.side))
            sink(Unstoppable,sign);
    }
    threats<White>(b,white,black,sink);
    threats<Black>(b,black,white,sink);
    sink(Tempo,b.side==White?1:-1);
}

template<class Sink>
inline Bits pawnFeatures(const Board &b,Sink &sink) {
    Bits a=pawnStructure<White>(b,sink);
    return a | pawnStructure<Black>(b,sink);
}
template<class Sink>
inline void features(const Board &b,Sink &sink) {
    dynamicFeatures(b,sink,pawnFeatures(b,sink));
}

inline Score accumulate(const Board &b,PawnCache *cache) {
    // Keep both lanes in one unsigned multiply-add. The low signed lane
    // never reaches 2^31; compensate for its sign before extracting eg.
    static constexpr auto packed=[] {
        std::array<uint64_t,N> w{};
        for (int i=0;i<N;++i)
            w[i]=(uint64_t(weights[i].eg)<<32)+weights[i].mg;
        return w;
    }();
    uint64_t total=0;
    auto sink=[&](int i,int n) { total += packed[i]*n; };
    if (cache) {
        Bits key=b.pawns ^ T.keys[King][b.king(White)] ^ T.keys[piece(Black,King)][b.king(Black)];
        auto &entry=(*cache)[key & (cache->size()-1)];
        if (entry.key!=key || !key) {
            Bits candidates=pawnFeatures(b,sink);
            entry={key,candidates,total};
        } else total=entry.score;
        dynamicFeatures(b,sink,entry.candidates);
    } else features(b,sink);
    return {int32_t(total),int32_t((total+0x80000000ULL)>>32)};
}

inline int evaluate(const Board &b,PawnCache *cache=nullptr) {
    int p=phase(b);
    auto [mg,eg]=accumulate(b,cache);
    int score=(mg*p+eg*(24-p))/24;
    int strong=score<0;
    if (p<=6) {
        if (endings && !b.types[Pawn] && count(b.sides[1-strong])==1 &&
            (b.pieces(strong,Queen) || b.pieces(strong,Rook) || b.pieces(strong,Bishop))) {
            if (modern && count(b.all())==4 && b.types[Bishop] && b.types[Knight]) {
                // Mate is possible in the two corners of the bishop's
                // color. Reward progress along the edge toward either.
                int weak=b.king(1-strong);
                int x=file(weak), y=rank(weak);
                if (!(b.types[Bishop]&Dark)) x=7-x;
                int corner=std::min(x+y,14-x-y);
                int edge=std::min({x,7-x,y,7-y});
                int win=1050-36*corner-42*edge-20*distance(weak,b.king(strong))
                    -9*distance(weak,first(b.types[Knight]));
                return b.side==strong ? win : -win;
            }
            // Drive the bare king to the rim and bring our king closer.
            int k=b.king(1-strong);
            int edge=std::min(file(k),7-file(k))+std::min(rank(k),7-rank(k));
            score+=(strong ? -1 : 1)*(230-18*edge-15*distance(k,b.king(strong)));
        }
        if (!b.pieces(strong,Pawn) && !b.pieces(strong,Rook) && !b.pieces(strong,Queen) &&
            count(b.sides[strong])<=2) score/=12;
        else if (!b.types[Pawn] && std::abs(score)<430) score/=4;
        else if (p==2 && count(b.types[Bishop])==2 && count(b.types[Bishop]&Dark)==1 &&
                 b.pieces(White,Bishop) && b.pieces(Black,Bishop)) score=score*5/8;
    }
    return b.side ? -score : score;
}
} // namespace chess::eval
