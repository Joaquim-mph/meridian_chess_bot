#pragma once
#include "eval.hpp"
#include <atomic>
#include <chrono>
#include <functional>
#include <memory>
#include <mutex>

namespace chess {
constexpr int MaxPly=128, Mate=31000, MateBound=Mate-MaxPly, Inf=32000;
using Clock = std::chrono::steady_clock;
struct Limits {
    uint64_t nodes=UINT64_MAX;
    int depth=MaxPly-2;
    int64_t softMs=0, hardMs=0;
};
struct Result {
    Move move=0;
    int score=0, depth=0, seldepth=0;
    int64_t ms=0;
    uint64_t nodes=0;
    std::vector<Move> pv;
};
using Report = std::function<void(const Result&)>;

bool see(const Board &b,Move m,int threshold);

class Search {
    enum { Upper=1, Lower=2, Exact=3 };
    struct Entry {
        Bits key;
        Move move;
        int16_t score, eval;
        uint8_t depth, stamp;
        int bound() const { return stamp&3; }
    };
    struct Cluster { Entry slot[4]; };
    struct Table {
        std::vector<Cluster> data;
        std::array<std::mutex,4096> locks;
    };
    std::shared_ptr<Table> tt;
    std::vector<std::unique_ptr<Search>> helpers;
    int workerId=0;
    bool parallel=false;
    std::atomic<uint64_t> visited{0};
    uint64_t allNodes() const;
    Result iterate(const Board &b,const std::vector<Bits> &previous,Limits budget,const Report &report);
    Search(int id,std::shared_ptr<Table> shared);
    uint8_t generation=0;
    Entry *probe(Bits key,Entry &snapshot);
    std::unique_lock<std::mutex> guard(Bits key);
    void save(Entry *e,Bits key,Move move,int score,int eval,int depth,int bound,int ply);

    // Histories for quiet moves, replies, captures and static eval error.
    struct History {
        int16_t quiet[2][4096]{}, reply[1024][1024]{}, capture[1024][7]{}, error[2][16384]{};
        int16_t placement[2][16384]{}, minor[2][16384]{}, sequence[1024][1024]{};
        int16_t gain[1024]{};
    };
    std::unique_ptr<History> hist;
    eval::PawnCache pawnCache{};
    struct Picker;
    struct Frame {
        Move killers[2]{}, pv[MaxPly]{};
        int length=0, eval=0, context=0, pvScore=0;
        bool quiet=false;
        Moves moves;
        int order[256];
        Move quiets[256], captures[256];
    };
    std::array<Frame,MaxPly+2> stack;
    std::vector<Bits> keys;
    int rootIndex=0;
    Limits limits;
    Clock::time_point start;
    uint64_t nodes=0;
    int seldepth=0;
    bool aborted=false;
    int64_t elapsed() const;
    bool draw(const Board &b,int ply);
    int search(const Board &b,int ply,int depth,int alpha,int beta,bool allowNull,Move exclude=0);
    int quietScore(const Board &b,Move m,int ply) const;
    void reward(const Board &b,Move best,int ply,int depth,int nq,int nc);
public:
    std::atomic<bool> stop{false};
    explicit Search(int mb=32);
    void resize(int mb);
    void setThreads(int n);
    void clear();
    Result think(const Board &b,const std::vector<Bits> &previous,Limits budget,Report report={});
};
} // namespace chess
