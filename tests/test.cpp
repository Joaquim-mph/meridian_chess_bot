#include "search.hpp"
#include "kpk.hpp"
#include <random>
#include <iostream>
using namespace chess;

static Board position(const std::string &fen) {
    Board b;
    assert(b.load(fen));
    return b;
}

// Both search filters must preserve legal checks and check evasions,
// including discovered checks and en passant evasions.
static void checkFilters(const Board &b) {
    Board::Checks checks(b);
    bool checked=b.check();
    Moves evasions;
    if (checked) evasions=b.evasions();
    for (Move m : b.generate()) {
        Board next=b;
        if (!next.play(m)) continue;
        if (next.check()) assert(checks.possible(b,m));
        if (checked) assert(std::find(evasions.begin(),evasions.end(),m)!=evasions.end());
    }
}

int main() {
    struct Case { const char *fen; int depth; uint64_t nodes; };
    const Case cases[] = {
        {Start,5,4865609},
        {"r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",4,4085603},
        {"8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",5,674624},
        {"r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1",4,422333},
        {"rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8",4,2103487},
        {"r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10",4,3894594},
    };
    for (auto test : cases) {
        auto n = perft(position(test.fen),test.depth);
        std::cout << test.fen << " depth " << test.depth << " = " << n << std::endl;
        assert(n==test.nodes);
    }
    auto pinned = position("4k3/8/8/r4pPK/8/8/8/8 w - f6 0 1");
    assert(!pinned.parse("g5f6"));
    assert(pinned.key==position("4k3/8/8/r4pPK/8/8/8/8 w - - 0 1").key);
    assert(position("4k3/8/8/r4pP1/7K/8/8/8 w - f6 0 1").parse("g5f6"));

    auto ep=position("7k/8/8/3pP3/4K3/8/8/8 w - d6 0 1");
    assert(ep.check() && ep.parse("e5d6"));
    checkFilters(ep);
    checkFilters(position("5k2/8/8/8/8/8/8/4K2R w K - 0 1"));

    // Exercise incremental updates and cached vs uncached feature extraction.
    std::mt19937 rng(1024);
    auto cache=std::make_unique<eval::PawnCache>();
    for (int game=0;game<80;++game) {
        Board b=position(Start);
        for (int ply=0;ply<150;++ply) {
            assert(eval::evaluate(b)==eval::evaluate(b,cache.get()));
            eval::Score expected{};
            auto sum=[&](int i,int n) { expected+=eval::weights.at(i)*n; };
            eval::features(b,sum);
            auto packed=eval::accumulate(b,cache.get());
            assert(expected.mg==packed.mg && expected.eg==packed.eg);
            checkFilters(b);
            Board rebuilt;
            for (int s=0;s<64;++s) if (b.squares[s]) rebuilt.toggle(s,b.squares[s]);
            assert(rebuilt.pawns==b.pawns);
            Bits extra=T.castle[b.rights] ^ (b.side ? T.turn : 0) ^ (b.ep<64 ? T.ep[file(b.ep)] : 0);
            assert((rebuilt.key ^ extra)==b.key);
            assert(b.king(White)<64 && b.king(Black)<64);
            assert(!b.attacked(b.king(1-b.side),b.side,b.all()));
            Moves moves=b.generate();
            bool played=false;
            while (moves.size) {
                int i=rng()%moves.size;
                Move m=moves.list[i];
                moves.list[i]=moves.list[--moves.size];
                Board next=b;
                if (next.play(m)) { b=next; played=true; break; }
            }
            if (!played) break;
        }
    }

    auto b=position("3r2k1/8/8/3p4/8/8/8/3Q2K1 w - - 0 1");
    assert(!see(b,b.parse("d1d5"),0));
    assert(see(b,b.parse("d1d5"),-875));
    assert(kpk().wins()==111282);
    assert(!kpk().lookup(position("k7/P7/K7/8/8/8/8/8 w - - 0 1")));
    assert(kpk().lookup(position("7k/4P3/4K3/8/8/8/8/8 w - - 0 1"))==2);
    assert(kpk().lookup(position("8/8/8/8/8/3k4/3p4/K7 b - - 0 1"))==2);
    auto search=std::make_unique<Search>(2);
    Limits lim{25000,6};
    auto mate=search->think(position("7k/8/5KQ1/8/8/8/8/8 w - - 99 1"),{},lim);
    assert(mate.score==Mate-1 && uci(mate.move)=="g6g7");
    auto checkmated=search->think(position("7k/6Q1/5K2/8/8/8/8/8 b - - 100 1"),{},lim);
    assert(!checkmated.move && checkmated.score==-Mate);
    auto stalemate=search->think(position("7k/5K2/6Q1/8/8/8/8/8 b - - 0 1"),{},lim);
    assert(!stalemate.move && !stalemate.score);
    auto fifty=search->think(position("4k3/8/8/8/8/8/8/4K2R w - - 100 51"),{},lim);
    assert(fifty.move && !fifty.score);
    auto three=position("4k3/8/8/8/8/8/8/4K2R w - - 8 5");
    auto drawn=search->think(three,{three.key,1,2,3,three.key,1,2,3},lim);
    assert(drawn.move && !drawn.nodes && !drawn.score);
    auto twice=search->think(three,{three.key,1,2,3},lim);
    assert(twice.nodes && twice.score>0);
    // Promoting to a queen stalemates. A rook leaves a legal king move.
    auto rook=position("8/k1P5/2K5/8/8/8/8/8 w - - 0 1");
    assert(uci(search->think(rook,{},lim).move)=="c7c8r");
    auto cap=search->think(position(Start),{},Limits{1000,30});
    assert(cap.nodes==1000 && cap.move);
    std::cout << "Board, ending and search checks passed" << std::endl;
}
