CXX ?= c++
CXXFLAGS ?= -O3 -DNDEBUG
FLAGS := -std=c++20 -Wall -Wextra -Wpedantic -Isrc -pthread
ifeq ($(shell uname),Darwin)
FLAGS += -isystem $(shell xcrun --show-sdk-path)/usr/include/c++/v1
endif

HEADERS := $(wildcard src/*.hpp)
all: build/meridian

build:
	mkdir -p $@

build/meridian: src/uci.cpp src/search.cpp $(HEADERS) | build
	$(CXX) $(FLAGS) $(CXXFLAGS) $(filter %.cpp,$^) -o $@

build/test: tests/test.cpp src/search.cpp $(HEADERS) | build
	$(CXX) $(FLAGS) $(CXXFLAGS) -UNDEBUG $(filter %.cpp,$^) -o $@

test: build/test build/meridian
	build/test
	python3 tests/uci.py

build/tune: tune/tune.cpp tune/archive.hpp $(HEADERS) | build
	$(CXX) $(FLAGS) $(CXXFLAGS) $< -o $@

build/teacher: tune/teacher.cpp src/search.cpp tune/archive.hpp $(HEADERS) | build
	$(CXX) $(FLAGS) $(CXXFLAGS) -DMERIDIAN_REVISION=3 $(filter %.cpp,$^) -o $@

build/distill: tune/tune.cpp tune/archive.hpp $(HEADERS) | build
	$(CXX) $(FLAGS) $(CXXFLAGS) -DMERIDIAN_DISTILL $< -o $@

.PHONY: all test

build/replay: tests/replay.cpp src/board.hpp | build
	$(CXX) $(FLAGS) $(CXXFLAGS) $< -o $@

replay: build/replay
	cat results/*.txt | build/replay
	python3 bench/summary.py

ifeq ($(shell uname)-$(shell command -v dotnet),Darwin-)
arena: arena-local
else
arena:
	python3 bench/prepare.py
	dotnet build bench/Arena.csproj -c Release
	dotnet build bench/Arena.csproj -c Clock -p:DefineConstants=CLOCK -p:Optimize=true
endif

build/host: bench/host.cpp | build
	$(CXX) $(FLAGS) -O2 $< -o $@

arena-local: build/host
	python3 bench/prepare.py
	python3 bench/local.py

.PHONY: arena arena-local replay

# Control binaries for the development matches. Same board, clock and UCI.
build/priors: FEATURES = -DMERIDIAN_REVISION=1 -DMERIDIAN_PRIORS
build/v1: FEATURES = -DMERIDIAN_REVISION=1 -DMERIDIAN_FITTED
build/blend: FEATURES = -DMERIDIAN_REVISION=1
build/v2 build/cache: FEATURES = -DMERIDIAN_REVISION=2
build/v3: FEATURES = -DMERIDIAN_REVISION=3
build/priors build/v1 build/blend build/v2 build/cache build/v3: src/uci.cpp src/search.cpp $(HEADERS) | build
	$(CXX) $(FLAGS) $(CXXFLAGS) $(FEATURES) $(filter %.cpp,$^) -o $@

variants: build/priors build/v1 build/blend build/v2 build/cache build/v3
.PHONY: variants

build/app: gui/App.swift gui/Players.swift gui/Tournament.swift | build
	swiftc -O -module-cache-path build/swift-cache $^ -o $@

build/smoke: gui/Smoke.swift gui/Players.swift gui/Tournament.swift | build
	swiftc -module-cache-path build/swift-cache $^ -o $@

build/Meridian.icns: gui/icon.swift gui/icon.svg | build
	swiftc -module-cache-path build/swift-cache $< -o build/icon
	build/icon

# Keep the GUI assembly independent of the instrumented benchmark players.
ifeq ($(shell command -v dotnet),)
GUI_WORKER := build/Chess-Challenge.dll
$(GUI_WORKER): build/host bench/local.py
else
GUI_WORKER := build/worker/Chess-Challenge.dll
endif

$(GUI_WORKER): gui/BotWorker.cs gui/Worker.csproj gui/players.py bench/prepare.py $(wildcard ../Bots/Bot_*.cs) | build
	python3 bench/prepare.py --api-only
ifeq ($(shell command -v dotnet),)
	python3 bench/local.py --api-only
endif
	python3 gui/players.py

gui: build/app build/meridian build/Meridian.icns $(GUI_WORKER)
	python3 gui/package.py

play: gui
	open build/Meridian.app

gui-test: gui build/smoke
	build/smoke
	build/smoke --quick

tournament-test: gui build/smoke
	node gui/tournament-test.mjs
	build/smoke --tournament

.PHONY: gui play gui-test tournament-test
