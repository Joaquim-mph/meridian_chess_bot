#pragma once
#include <algorithm>
#include <array>
#include <bit>
#include <cassert>
#include <cstdint>
#include <sstream>
#include <string>
#include <vector>

namespace chess {
using Bits = uint64_t;
using Move = uint16_t;
enum { White, Black };
constexpr int Empty=0, Pawn=1, Knight=2, Bishop=3, Rook=4, Queen=5, King=6;
enum { Normal, EnPassant = 6, Castle = 7 }; // 2..5 are promotions
constexpr int value[] = {0,100,320,335,510,975,20000};
constexpr Bits FileA = 0x0101010101010101ULL, FileH = FileA << 7;
constexpr Bits Dark = 0xaa55aa55aa55aa55ULL;
constexpr const char *Start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

constexpr int file(int s) { return s & 7; }
constexpr int rank(int s) { return s >> 3; }
constexpr int relative(int c, int s) { return s ^ (c * 56); }
constexpr int color(int p) { return p >> 3; }
constexpr int kind(int p) { return p & 7; }
constexpr int piece(int c, int k) { return c * 8 + k; }
constexpr int push(int c) { return 8 - 16*c; }
constexpr Bits bit(int s) { return Bits(1) << s; }
constexpr Bits column(int s) { return FileA << file(s); }
constexpr int count(Bits b) { return std::popcount(b); }
constexpr int first(Bits b) { return std::countr_zero(b); }
inline int pop(Bits &b) { int s = first(b); b &= b-1; return s; }
constexpr int distance(int s, int t) {
    return std::max(std::abs(file(s)-file(t)), std::abs(rank(s)-rank(t)));
}
constexpr Move moveOf(int s, int t, int flag = Normal) { return s | (t << 6) | (flag << 12); }
constexpr int from(Move m) { return m & 63; }
constexpr int to(Move m) { return (m >> 6) & 63; }
constexpr int flag(Move m) { return m >> 12; }
constexpr int promo(Move m) { return flag(m) < EnPassant ? flag(m) : 0; }
inline std::string name(int s) { return {char('a'+file(s)),char('1'+rank(s))}; }
inline std::string uci(Move m) {
    if (!m) return "0000";
    auto str = name(from(m))+name(to(m));
    if (promo(m)) str += "  nbrq"[promo(m)];
    return str;
}

inline Bits pawnAttacks(int c, Bits b) {
    Bits side = ((b & ~FileA) >> 1) | ((b & ~FileH) << 1);
    return c == White ? side << 8 : side >> 8;
}

// All tables are immutable after startup. For each line store the two
// half-rays in increasing and decreasing square order, excluding the origin.
struct Tables {
    struct Ray {
        Bits lo, hi;
        Bits attacks(Bits occ) const {
            Bits pos = occ & hi;
            int stop = 63 - std::countl_zero((occ & lo) | 1);
            return (lo & (~Bits(0) << stop)) | (hi & (pos ^ (pos-1)));
        }
    } ray[64][4]{};
    Bits knight[64]{}, king[64]{}, pawn[2][64]{}, keys[16][64]{}, castle[16]{}, ep[9]{}, turn;
    uint8_t rights[64]{};
    Tables() {
        uint64_t seed = 20261231;
        auto next = [&]() {
            Bits z = (seed += 0x9e3779b97f4a7c15ULL);
            z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
            z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
            return z ^ (z >> 31);
        };
        for (auto &row : keys) for (auto &x : row) x = next();
        for (auto &x : castle) x = next();
        for (auto &x : ep) x = next();
        turn = next();
        for (int s=0; s<64; ++s) {
            rights[s] = 15;
            for (int t=0; t<64; ++t) {
                int x = file(t)-file(s), y = rank(t)-rank(s);
                if (distance(s,t)==1) king[s] |= bit(t);
                if (x*x+y*y==5) knight[s] |= bit(t);
                int d = x==0 ? 0 : y==0 ? 1 : x==y ? 2 : x==-y ? 3 : -1;
                if (s!=t && d>=0) (s>t ? ray[s][d].lo : ray[s][d].hi) |= bit(t);
            }
            for (int c : {White,Black}) pawn[c][s] = pawnAttacks(c,bit(s));
        }
        for (int c : {White,Black}) {
            rights[relative(c,0)] &= ~(2 << (2*c));
            rights[relative(c,7)] &= ~(1 << (2*c));
            rights[relative(c,4)] &= ~(3 << (2*c));
        }
    }
};
inline const Tables T;

inline Bits rook(int s, Bits occ) {
    return T.ray[s][0].attacks(occ) | T.ray[s][1].attacks(occ);
}
inline Bits bishop(int s, Bits occ) {
    return T.ray[s][2].attacks(occ) | T.ray[s][3].attacks(occ);
}
inline Bits attacks(int k, int s, Bits occ) {
    switch (k) {
    case Knight: return T.knight[s];
    case Bishop: return bishop(s,occ);
    case Rook: return rook(s,occ);
    case Queen: return rook(s,occ) | bishop(s,occ);
    default: return T.king[s];
    }
}

struct Moves {
    Move list[256];
    int size = 0;
    void add(int a,int b,int f=0) { list[size++] = moveOf(a,b,f); }
    void promotions(int a,int b) {
        for (int k=Queen; k>=Knight; --k) add(a,b,k);
    }
    const Move *begin() const { return list; }
    const Move *end() const { return list+size; }
};

struct Board {
    Bits sides[2]{}, types[7]{}, key=0, pawns=0;
    uint8_t squares[64]{};
    int side=White, rights=0, ep=64, halfmove=0;

    Bits all() const { return sides[White] | sides[Black]; }
    Bits pieces(int c, int k) const { return sides[c] & types[k]; }
    int king(int c) const { return first(pieces(c,King)); }
    int victim(Move m) const { return flag(m)==EnPassant ? Pawn : kind(squares[to(m)]); }
    bool quiet(Move m) const { return !victim(m) && !promo(m); }

    void toggle(int s, int p) {
        sides[color(p)] ^= bit(s);
        types[kind(p)] ^= bit(s);
        squares[s] ^= p;
        key ^= T.keys[p][s];
        if (kind(p)==Pawn) pawns ^= T.keys[p][s];
    }

    bool attacked(int s, int c, Bits occ) const {
        Bits them = sides[c] & occ;
        if (them & ((T.pawn[1-c][s] & types[Pawn]) | (T.knight[s] & types[Knight])
                    | (T.king[s] & types[King]))) return true;
        return (bishop(s,occ) & them & (types[Bishop] | types[Queen]))
            || (rook(s,occ) & them & (types[Rook] | types[Queen]));
    }
    bool check() const { return attacked(king(side),1-side,all()); }
    bool insufficient() const {
        if (types[Pawn] | types[Rook] | types[Queen]) return false;
        if (types[Knight]) return count(types[Knight] | types[Bishop])==1;
        return !(types[Bishop] & Dark) || !(types[Bishop] & ~Dark);
    }

    // Keep EP in the key only if at least one legal capture exists. Removing
    // both pawns can expose a rook even when neither pawn is pinned alone.
    void setEp(int t) {
        int taken = t - push(side);
        if (squares[t] || squares[taken]!=piece(1-side,Pawn)) return;
        Bits options = T.pawn[1-side][t] & pieces(side,Pawn);
        while (options) {
            int s = pop(options);
            if (!attacked(king(side),1-side,(all() ^ bit(s) ^ bit(taken)) | bit(t))) {
                ep = t;
                key ^= T.ep[file(t)];
                return;
            }
        }
    }

    void pass() {
        if (ep!=64) key ^= T.ep[file(ep)];
        ep = 64;
        side ^= 1;
        key ^= T.turn;
        halfmove = 0;
    }

    // Copy the compact board at a branch. Undo consists of discarding it.
    // Input must have been generated on this board.
    bool play(Move m) {
        int us=side, s=from(m), t=to(m), p=squares[s], taken=squares[t];
        int clock = taken || kind(p)==Pawn ? 0 : halfmove+1;
        pass();
        halfmove = clock;
        toggle(s,p);
        if (taken) toggle(t,taken);
        if (flag(m)==EnPassant) toggle(t-push(us),piece(side,Pawn));
        if (flag(m)==Castle) {
            toggle((t>s ? s+3 : s-4),piece(us,Rook));
            toggle((s+t)/2,piece(us,Rook));
        }
        toggle(t,promo(m) ? piece(us,promo(m)) : p);
        key ^= T.castle[rights];
        rights &= T.rights[s] & T.rights[t];
        key ^= T.castle[rights];
        if (attacked(king(us),side,all())) return false;
        if (kind(p)==Pawn && std::abs(s-t)==16) setEp((s+t)/2);
        return true;
    }

    // Tactical mode includes all promotions. Check evasions use full mode.
    Moves generate(bool tactical=false) const {
        Moves moves;
        Bits occ=all(), enemy=sides[1-side], targets=tactical?enemy:~sides[side];
        Bits bb=pieces(side,Pawn);
        int step=push(side);
        while (bb) {
            int s=pop(bb), t=s+step;
            bool last = rank(relative(side,s))==6;
            if (!squares[t]) {
                if (last) moves.promotions(s,t);
                else if (!tactical) {
                    moves.add(s,t);
                    if (rank(relative(side,s))==1 && !squares[t+step]) moves.add(s,t+step);
                }
            }
            Bits caps = T.pawn[side][s] & enemy;
            while (caps) {
                t=pop(caps);
                if (last) moves.promotions(s,t);
                else moves.add(s,t);
            }
            if (ep!=64 && (T.pawn[side][s] & bit(ep))) moves.add(s,ep,EnPassant);
        }
        for (int k=Knight; k<=King; ++k) {
            bb=pieces(side,k);
            while (bb) {
                int s=pop(bb);
                Bits dst=attacks(k,s,occ) & targets;
                while (dst) moves.add(s,pop(dst));
            }
        }
        int cr=(rights >> (side*2)) & 3;
        if (cr && !tactical) {
            int s=relative(side,4);
            if (squares[s]==piece(side,King) && !check()) {
                if ((cr&1) && squares[s+3]==piece(side,Rook) && !(occ & (Bits(6)<<s))
                    && !attacked(s+1,1-side,occ)) moves.add(s,s+2,Castle);
                if ((cr&2) && squares[s-4]==piece(side,Rook) && !(occ & (Bits(7)<<(s-3)))
                    && !attacked(s-1,1-side,occ)) moves.add(s,s-2,Castle);
            }
        }
        return moves;
    }

    // A non-king evasion must capture the checker or block a line.
    // EP can remove a checking pawn without landing on its square.
    Moves evasions() const {
        Moves moves=generate();
        int s=king(side), kept=0;
        Bits mask=rook(s,all())|bishop(s,all())|T.knight[s];
        for (Move m : moves)
            if (from(m)==s || (mask & bit(to(m))) || flag(m)==EnPassant)
                moves.list[kept++]=m;
        moves.size=kept;
        return moves;
    }

    // Superset of checking moves. A discovery must vacate a king ray.
    struct Checks {
        int target;
        Bits rays;
        explicit Checks(const Board &b) : target(b.king(1-b.side)),
            rays(rook(target,b.all())|bishop(target,b.all())) {}
        bool possible(const Board &b,Move m) const {
            if (flag(m) || (rays & bit(from(m)))) return true;
            int k=kind(b.squares[from(m)]);
            Bits targets=k==Knight ? T.knight[target] : k==Pawn ? T.pawn[1-b.side][target] : rays;
            return targets & bit(to(m));
        }
    };

    bool hasMove() const {
        for (Move m : generate()) if (Board(*this).play(m)) return true;
        return false;
    }
    Move parse(const std::string &str) const {
        if (str.size()!=4 && str.size()!=5) return 0;
        int s=str[0]-'a'+8*(str[1]-'1'), t=str[2]-'a'+8*(str[3]-'1');
        for (Move m : generate()) {
            if (from(m)==s && to(m)==t && uci(m)==str && Board(*this).play(m)) return m;
        }
        return 0;
    }
    bool load(const std::string &fen) {
        *this = Board{};
        std::istringstream in(fen);
        std::string board,turn,cr,target;
        if (!(in>>board>>turn>>cr>>target)) return false;
        int r=7,f=0;
        const std::string symbols=" PNBRQK  pnbrqk";
        for (char ch : board) {
            if (ch=='/') {
                if (f!=8 || --r<0) return false;
                f=0;
            } else if (ch>='1' && ch<='8') f+=ch-'0';
            else {
                auto p=symbols.find(ch);
                if (p==std::string::npos || f>=8) return false;
                toggle(8*r+f++,int(p));
            }
        }
        if (r || f!=8 || count(pieces(White,King))!=1 || count(pieces(Black,King))!=1 ||
            (types[Pawn]&0xff000000000000ffULL) || (turn!="w" && turn!="b")) return false;
        if (turn=="b") { side=Black; key ^= T.turn; }
        if (attacked(king(1-side),side,all())) return false;
        for (int i=0; i<4; ++i) if (cr.find("KQkq"[i])!=std::string::npos) rights |= 1<<i;
        key ^= T.castle[rights];
        if (target!="-") {
            if (target.size()!=2 || target[0]<'a' || target[0]>'h' || target[1]!="63"[side]) return false;
            setEp(8*(target[1]-'1')+target[0]-'a');
        }
        in >> halfmove;
        return halfmove>=0 && halfmove<=1000000;
    }
};

inline uint64_t perft(const Board &b,int depth) {
    if (depth==0) return 1;
    uint64_t nodes=0;
    for (Move m : b.generate()) {
        Board next=b;
        if (next.play(m)) nodes += perft(next,depth-1);
    }
    return nodes;
}
} // namespace chess
