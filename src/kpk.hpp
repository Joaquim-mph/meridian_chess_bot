#pragma once
#include "board.hpp"

namespace chess {
// White owns the lone pawn, on files a..d. A nonzero byte means a
// proven win and stores one plus the plies to conversion or mate.
class PawnEnding {
    static constexpr int Size=2*64*64*24;
    std::array<uint8_t,Size> win{};
    static int index(int pawn,int wk,int bk,int side) {
        return (((rank(pawn)-1)*4+file(pawn))*64+wk)*128+bk*2+side;
    }

    int prove(int p,int w,int b,int side) const {
        if (w==p || b==p || distance(w,b)<=1) return 0;
        Bits threatened=T.pawn[White][p];
        if (side==Black) {
            Bits moves=T.king[b] & ~(T.king[w] | threatened);
            if (moves & bit(p)) return 0; // can take the pawn
            if (!moves) return (threatened & bit(b)) ? 1 : 0;
            int slowest=0;
            while (moves) {
                int n=win[index(p,w,pop(moves),White)];
                if (!n) return 0;
                slowest=std::max(slowest,n);
            }
            return slowest+1;
        }
        if (threatened & bit(b)) return 0;
        int fastest=255;
        auto consider=[&](int n) { if (n) fastest=std::min(fastest,n); };
        Bits moves=T.king[w] & ~(T.king[b] | bit(p));
        while (moves) consider(win[index(p,pop(moves),b,Black)]);
        int next=p+8;
        if (next!=b && next!=w) {
            if (rank(p)==6) {
                // If the promotion is safe, either Q or R wins. A rook
                // avoids a possible queen stalemate.
                if (distance(next,b)>1 || distance(next,w)==1) consider(1);
            } else {
                consider(win[index(next,w,b,Black)]);
                if (rank(p)==1 && next+8!=w && next+8!=b)
                    consider(win[index(next+8,w,b,Black)]);
            }
        }
        return fastest<255 ? fastest+1 : 0;
    }
public:
    PawnEnding() {
        // Alternate sides, so each sweep only reads the preceding layer.
        for (int side=White;;side^=1) {
            int changed=0;
            for (int i=side;i<Size;i+=2) {
                if (win[i]) continue;
                int square=i>>13;
                int p=(square/4+1)*8+square%4;
                int v=prove(p,(i>>7)&63,(i>>1)&63,side);
                if (v) { ++changed; win[i]=uint8_t(v); }
            }
            if (!changed) break;
        }
    }
    int lookup(const Board &b) const {
        int p=first(b.types[Pawn]), owner=color(b.squares[p]);
        int flip=owner*56 ^ (file(p)>3 ? 7 : 0);
        return win[index(p^flip,b.king(owner)^flip,b.king(1-owner)^flip,b.side^owner)];
    }
    int wins() const { return Size-int(std::count(win.begin(),win.end(),0)); }
};
inline const PawnEnding &kpk() {
    static const PawnEnding table;
    return table;
}
} // namespace chess
