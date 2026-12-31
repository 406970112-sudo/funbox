package httpapi

// codex resource search integration marker
import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"my-first-expo-app/backend/internal/access"
	"my-first-expo-app/backend/internal/auth"
	"my-first-expo-app/backend/internal/blog"
	"my-first-expo-app/backend/internal/borrowledger"
	"my-first-expo-app/backend/internal/config"
	"my-first-expo-app/backend/internal/cookingguide"
	"my-first-expo-app/backend/internal/cooling"
	"my-first-expo-app/backend/internal/dailylucksign"
	"my-first-expo-app/backend/internal/daysleft"
	"my-first-expo-app/backend/internal/diary"
	"my-first-expo-app/backend/internal/dnfactivity"
	"my-first-expo-app/backend/internal/feedback"
	"my-first-expo-app/backend/internal/focus"
	"my-first-expo-app/backend/internal/foodrecommendation"
	"my-first-expo-app/backend/internal/giftledger"
	"my-first-expo-app/backend/internal/gooutchecklist"
	"my-first-expo-app/backend/internal/homeconsumables"
	"my-first-expo-app/backend/internal/homemanual"
	"my-first-expo-app/backend/internal/homerecommendation"
	"my-first-expo-app/backend/internal/leftovermanager"
	"my-first-expo-app/backend/internal/lottery"
	"my-first-expo-app/backend/internal/lotterylab"
	"my-first-expo-app/backend/internal/marketradar"
	"my-first-expo-app/backend/internal/membership"
	"my-first-expo-app/backend/internal/meme"
	"my-first-expo-app/backend/internal/miniadmin"
	"my-first-expo-app/backend/internal/minidays"
	"my-first-expo-app/backend/internal/moments"
	"my-first-expo-app/backend/internal/news"
	"my-first-expo-app/backend/internal/notebook"
	"my-first-expo-app/backend/internal/novelagent"
	"my-first-expo-app/backend/internal/parkinglocation"
	"my-first-expo-app/backend/internal/partymemorycard"
	"my-first-expo-app/backend/internal/plantid"
	"my-first-expo-app/backend/internal/priceradar"
	"my-first-expo-app/backend/internal/procrastinator"
	"my-first-expo-app/backend/internal/quiethome"
	"my-first-expo-app/backend/internal/reading"
	"my-first-expo-app/backend/internal/realtime"
	"my-first-expo-app/backend/internal/recommendation"
	"my-first-expo-app/backend/internal/resourcesearch"
	"my-first-expo-app/backend/internal/score"
	"my-first-expo-app/backend/internal/shoppingroute"
	"my-first-expo-app/backend/internal/sizelibrary"
	"my-first-expo-app/backend/internal/social"
	"my-first-expo-app/backend/internal/stockalert"
	"my-first-expo-app/backend/internal/timecapsule"
	"my-first-expo-app/backend/internal/translation"
	"my-first-expo-app/backend/internal/tts"
	"my-first-expo-app/backend/internal/whereisit"
	"my-first-expo-app/backend/internal/whodoesit"
)

type Server struct {
	giftLedger                *giftledger.Store
	miniDays                  *minidays.Store
	daysTemplate              *daysLeftTemplate
	memeService               *meme.Service
	memeContext               context.Context
	memeMediaRateLimiter      *RateLimiter
	accessStore               *access.Store
	authService               *auth.Service
	blogService               *blog.Service
	borrowLedgerStore         *borrowledger.Store
	cfg                       config.Config
	coolingStore              *cooling.Store
	cookingGuideService       *cookingguide.Service
	dailyLuckSignService      *dailylucksign.Service
	feedbackService           *feedback.Service
	foodRecommendationService *foodrecommendation.Service
	focusStore                *focus.Store
	homeConsumablesStore      *homeconsumables.Store
	homeRecommendationService *homerecommendation.Service
	goOutChecklistService     *gooutchecklist.Service
	homeManualStore           *homemanual.Store
	rateLimiter               *RateLimiter
	authRateLimiter           *RateLimiter
	scoreCreateRateLimiter    *RateLimiter
	realtimeHub               *realtime.Hub
	battleVoice               battleVoiceHub
	zombieRooms               *zombieHub
	featureEvents             featureEvents
	lotteryService            lotteryHistoryService
	lotteryDrawService        lotteryDrawQueryService
	lotteryLabService         lotteryLabHistoryService
	leftoverManagerStore      *leftovermanager.Store
	marketRadarService        marketRadarSnapshotService
	membershipService         *membership.Service
	diaryService              *diary.Service
	notebookService           *notebook.Service
	daysLeftStore             *daysleft.Store
	procrastinatorStore       *procrastinator.Store
	dnfActivityService        dnfActivityService
	momentsService            *moments.Service
	newsService               newsFeedService
	parkingLocationStore      *parkinglocation.Store
	partyMemoryCardStore      *partymemorycard.Store
	plantIDService            *plantid.Service
	priceRadarService         *priceradar.Service
	quietHomeService          *quiethome.Service
	readingService            *reading.Service
	readingImporter           *reading.Importer
	recommendationService     *recommendation.Service
	resourceSearchService     resourceSearchService
	scoreService              *score.Service
	socialStore               *social.Store
	sizeLibraryStore          *sizelibrary.Store
	shoppingRouteStore        *shoppingroute.DB
	shoppingRouteProvider     *shoppingroute.OpenFoodFactsProvider
	stockAlertService         stockAlertService
	timeCapsuleStore          *timecapsule.Store
	translationService        *translation.Service
	ttsService                *tts.Service
	novelAgentService         *novelagent.Service
	novelAgentStore           *novelagent.Store
	whoDoesItStore            *whodoesit.Store
	whereIsItStore            *whereisit.Store
}

func NewServer(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(cfg, ttsService, translationService, authService, socialStore, accessStore, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, scoreServices...)
}

func NewServerWithNews(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	newsService *news.Service,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(cfg, ttsService, translationService, authService, socialStore, accessStore, newsService, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, scoreServices...)
}

func NewServerWithReadingAndNews(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	newsService *news.Service,
	readingService *reading.Service,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(
		cfg,
		ttsService,
		translationService,
		authService,
		socialStore,
		accessStore,
		newsService,
		readingService,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		scoreServices...,
	)
}

func NewServerWithReadingNewsAndFeedback(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	newsService *news.Service,
	readingService *reading.Service,
	feedbackService *feedback.Service,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(
		cfg,
		ttsService,
		translationService,
		authService,
		socialStore,
		accessStore,
		newsService,
		readingService,
		feedbackService,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		scoreServices...,
	)
}

func NewServerWithReadingNewsFeedbackAndFocus(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	newsService *news.Service,
	readingService *reading.Service,
	feedbackService *feedback.Service,
	focusStore *focus.Store,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(
		cfg,
		ttsService,
		translationService,
		authService,
		socialStore,
		accessStore,
		newsService,
		readingService,
		feedbackService,
		focusStore,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		scoreServices...,
	)
}

func NewServerWithMembership(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	newsService *news.Service,
	readingService *reading.Service,
	feedbackService *feedback.Service,
	focusStore *focus.Store,
	membershipService *membership.Service,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(
		cfg,
		ttsService,
		translationService,
		authService,
		socialStore,
		accessStore,
		newsService,
		readingService,
		feedbackService,
		focusStore,
		membershipService,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		scoreServices...,
	)
}

func NewServerWithMembershipAndRecommendation(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	newsService *news.Service,
	readingService *reading.Service,
	feedbackService *feedback.Service,
	focusStore *focus.Store,
	membershipService *membership.Service,
	recommendationService *recommendation.Service,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(
		cfg,
		ttsService,
		translationService,
		authService,
		socialStore,
		accessStore,
		newsService,
		readingService,
		feedbackService,
		focusStore,
		membershipService,
		recommendationService,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		scoreServices...,
	)
}

func NewServerWithMembershipRecommendationAndFood(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	newsService *news.Service,
	readingService *reading.Service,
	feedbackService *feedback.Service,
	focusStore *focus.Store,
	membershipService *membership.Service,
	recommendationService *recommendation.Service,
	foodRecommendationService *foodrecommendation.Service,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(
		cfg,
		ttsService,
		translationService,
		authService,
		socialStore,
		accessStore,
		newsService,
		readingService,
		feedbackService,
		focusStore,
		membershipService,
		recommendationService,
		foodRecommendationService,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		scoreServices...,
	)
}

func NewServerWithMoments(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	newsService *news.Service,
	readingService *reading.Service,
	feedbackService *feedback.Service,
	focusStore *focus.Store,
	membershipService *membership.Service,
	recommendationService *recommendation.Service,
	foodRecommendationService *foodrecommendation.Service,
	momentsService *moments.Service,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(
		cfg,
		ttsService,
		translationService,
		authService,
		socialStore,
		accessStore,
		newsService,
		readingService,
		feedbackService,
		focusStore,
		membershipService,
		recommendationService,
		foodRecommendationService,
		nil,
		momentsService,
		nil,
		nil,
		nil,
		nil,
		scoreServices...,
	)
}

func NewServerWithDiary(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	newsService *news.Service,
	readingService *reading.Service,
	feedbackService *feedback.Service,
	focusStore *focus.Store,
	membershipService *membership.Service,
	recommendationService *recommendation.Service,
	foodRecommendationService *foodrecommendation.Service,
	cookingGuideService *cookingguide.Service,
	momentsService *moments.Service,
	diaryService *diary.Service,
	homeRecommendationService *homerecommendation.Service,
	resourceSearchStore *resourcesearch.Store,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(
		cfg,
		ttsService,
		translationService,
		authService,
		socialStore,
		accessStore,
		newsService,
		readingService,
		feedbackService,
		focusStore,
		membershipService,
		recommendationService,
		foodRecommendationService,
		cookingGuideService,
		momentsService,
		diaryService,
		homeRecommendationService,
		resourceSearchStore,
		nil,
		scoreServices...,
	)
}

func NewServerWithBlog(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	newsService *news.Service,
	readingService *reading.Service,
	feedbackService *feedback.Service,
	focusStore *focus.Store,
	membershipService *membership.Service,
	recommendationService *recommendation.Service,
	foodRecommendationService *foodrecommendation.Service,
	cookingGuideService *cookingguide.Service,
	momentsService *moments.Service,
	diaryService *diary.Service,
	homeRecommendationService *homerecommendation.Service,
	resourceSearchStore *resourcesearch.Store,
	blogService *blog.Service,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(
		cfg,
		ttsService,
		translationService,
		authService,
		socialStore,
		accessStore,
		newsService,
		readingService,
		feedbackService,
		focusStore,
		membershipService,
		recommendationService,
		foodRecommendationService,
		cookingGuideService,
		momentsService,
		diaryService,
		homeRecommendationService,
		resourceSearchStore,
		blogService,
		scoreServices...,
	)
}

func NewServerWithHomeRecommendation(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	homeRecommendationService *homerecommendation.Service,
	scoreServices ...*score.Service,
) *http.Server {
	return newServer(
		cfg,
		ttsService,
		translationService,
		authService,
		socialStore,
		accessStore,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		nil,
		homeRecommendationService,
		nil,
		nil,
		scoreServices...,
	)
}

func newServer(
	cfg config.Config,
	ttsService *tts.Service,
	translationService *translation.Service,
	authService *auth.Service,
	socialStore *social.Store,
	accessStore *access.Store,
	newsService *news.Service,
	readingService *reading.Service,
	feedbackService *feedback.Service,
	focusStore *focus.Store,
	membershipService *membership.Service,
	recommendationService *recommendation.Service,
	foodRecommendationService *foodrecommendation.Service,
	cookingGuideService *cookingguide.Service,
	momentsService *moments.Service,
	diaryService *diary.Service,
	homeRecommendationService *homerecommendation.Service,
	resourceSearchStore *resourcesearch.Store,
	blogService *blog.Service,
	scoreServices ...*score.Service,
) *http.Server {
	var scoreService *score.Service
	if len(scoreServices) > 0 {
		scoreService = scoreServices[0]
	}
	var plantIDService *plantid.Service
	plantIDStore, err := plantid.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open plant id database failed: %v", err)
	} else {
		plantIDService = plantid.NewService(plantid.Config{
			APIKey:         cfg.PlantID.APIKey,
			BaseURL:        cfg.PlantID.BaseURL,
			Project:        cfg.PlantID.Project,
			MaxMatches:     cfg.PlantID.MaxMatches,
			CacheTTL:       cfg.PlantID.CacheTTL,
			RequestTimeout: cfg.PlantID.RequestTimeout,
		}, plantIDStore)
	}
	var readingImporter *reading.Importer
	if readingService != nil {
		readingImporter = reading.NewImporter(readingService.Store(), reading.ImporterOptions{
			StorageDir:          cfg.Storage.ReadingDir,
			MaxUploadBytes:      cfg.Storage.MaxReadingUploadBytes,
			MaxExtractedBytes:   cfg.Storage.MaxReadingExtractedBytes,
			MaxEntries:          2000,
			MaxCompressionRatio: 1000,
		})
	}
	var stockAlertService *stockalert.Service
	stockAlertStore, err := stockalert.OpenStore(cfg.Database.Path, cfg.StockAlert.Secret)
	if err != nil {
		log.Printf("open stock alert database failed: %v", err)
	} else {
		stockAlertService = stockalert.NewService(stockalert.Config{
			CacheTTL:               cfg.StockAlert.CacheTTL,
			MonitorInterval:        cfg.StockAlert.MonitorInterval,
			IntradayRefresh:        cfg.StockAlert.IntradayRefresh,
			QuoteBaseURL:           cfg.StockAlert.QuoteBaseURL,
			DelayedQuoteBaseURL:    cfg.StockAlert.DelayedQuoteBaseURL,
			HistoryBaseURL:         cfg.StockAlert.HistoryBaseURL,
			SearchBaseURL:          cfg.StockAlert.SearchBaseURL,
			TencentBaseURL:         cfg.StockAlert.TencentBaseURL,
			TencentQuoteBaseURL:    cfg.StockAlert.TencentQuoteBaseURL,
			RequestTimeout:         cfg.StockAlert.RequestTimeout,
			DeepSeekRequestTimeout: cfg.DeepSeek.RequestTimeout,
			MaxWatchPerUser:        cfg.StockAlert.MaxWatchPerUser,
			AnalysisDailyLimit:     cfg.StockAlert.AnalysisDailyLimit,
			MinKlines:              cfg.StockAlert.MinKlines,
			QuoteMaxAge:            cfg.StockAlert.QuoteMaxAge,
			SendKey:                cfg.StockAlert.SendKey,
			Secret:                 cfg.StockAlert.Secret,
			Enabled:                cfg.StockAlert.Enabled,
			DeepSeekBaseURL:        cfg.DeepSeek.BaseURL,
			DeepSeekAPIKey:         cfg.DeepSeek.APIKey,
			DeepSeekModel:          cfg.DeepSeek.StockModel,
		}, stockAlertStore)
	}
	var dnfActivitySvc *dnfactivity.Service
	dnfActivityStore, err := dnfactivity.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open dnf activity database failed: %v", err)
	} else {
		dnfActivitySvc = dnfactivity.NewService(dnfactivity.ServiceConfig{
			SourceURL:     cfg.DNFActivity.SourceURL,
			SyncInterval:  cfg.DNFActivity.SyncInterval,
			CacheTTL:      cfg.DNFActivity.CacheTTL,
			PageSize:      cfg.DNFActivity.PageSize,
			MaxFavorites:  cfg.DNFActivity.MaxFavorites,
			DetailTimeout: cfg.DNFActivity.DetailTimeout,
		}, dnfActivityStore)
	}
	var priceRadarService *priceradar.Service
	priceRadarStore, err := priceradar.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open price radar database failed: %v", err)
	} else {
		priceRadarService = priceradar.NewService(
			priceradar.NewProvider(priceradar.Config{
				BaseURL:        cfg.PriceRadar.BaseURL,
				CacheTTL:       cfg.PriceRadar.CacheTTL,
				RequestTimeout: cfg.PriceRadar.RequestTimeout,
			}),
			priceRadarStore,
			cfg.PriceRadar.StorageDir,
			cfg.PriceRadar.MaxImageBytes,
			cfg.PriceRadar.MaxImages,
			cfg.Server.PublicBaseURL,
		)
	}
	var daysLeftStore *daysleft.Store
	daysLeftStore, err = daysleft.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open days left database failed: %v", err)
	}
	var homeConsumablesStore *homeconsumables.Store
	homeConsumablesStore, err = homeconsumables.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open home consumables database failed: %v", err)
	}
	var coolingStore *cooling.Store
	coolingStore, err = cooling.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open cooling database failed: %v", err)
	}
	var dailyLuckSignService *dailylucksign.Service
	dailyLuckSignStore, dailyLuckErr := dailylucksign.OpenStore(cfg.Database.Path)
	if dailyLuckErr != nil {
		log.Printf("open daily luck sign database failed: %v", dailyLuckErr)
	} else {
		dailyLuckSignService = dailylucksign.NewService(dailyLuckSignStore, dailylucksign.NewOpenMeteoProvider(15*time.Second))
	}
	var whoDoesItStore *whodoesit.Store
	whoDoesItStore, err = whodoesit.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open who does it database failed: %v", err)
	}
	var whereIsItStore *whereisit.Store
	whereIsItStore, err = whereisit.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open where is it database failed: %v", err)
	}
	var procrastinatorStore *procrastinator.Store
	procrastinatorStore, err = procrastinator.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open procrastinator database failed: %v", err)
	}
	openMeteoProvider := gooutchecklist.NewOpenMeteoProvider(15 * time.Second)
	var goOutChecklistStore *gooutchecklist.Store
	goOutChecklistStore, err = gooutchecklist.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open go out checklist database failed: %v", err)
	}
	var goOutChecklistService *gooutchecklist.Service
	if goOutChecklistStore != nil {
		goOutChecklistService = gooutchecklist.NewService(goOutChecklistStore, openMeteoProvider)
	}
	var leftoverManagerStore *leftovermanager.Store
	leftoverManagerStore, err = leftovermanager.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open leftover manager database failed: %v", err)
	}
	var timeCapsuleStore *timecapsule.Store
	timeCapsuleStore, err = timecapsule.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open time capsule database failed: %v", err)
	}
	var sizeLibraryStore *sizelibrary.Store
	sizeLibraryStore, err = sizelibrary.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open size library database failed: %v", err)
	}
	var shoppingRouteStore *shoppingroute.DB
	shoppingRouteStore, err = shoppingroute.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open shopping route database failed: %v", err)
	}
	shoppingRouteProvider := shoppingroute.NewOpenFoodFactsProvider(nil)
	var partyMemoryCardStore *partymemorycard.Store
	partyMemoryCardStore, err = partymemorycard.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open party memory card database failed: %v", err)
	}
	var homeManualStore *homemanual.Store
	homeManualStore, err = homemanual.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open home manual database failed: %v", err)
	}
	var borrowLedgerStore *borrowledger.Store
	borrowLedgerStore, err = borrowledger.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open borrow ledger database failed: %v", err)
	}
	var parkingLocationStore *parkinglocation.Store
	parkingLocationStore, err = parkinglocation.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open parking location database failed: %v", err)
	}
	realtimeHub := realtime.NewHub()
	var novelAgentStore *novelagent.Store
	var novelAgentService *novelagent.Service
	novelAgentStore, err = novelagent.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open novel agent database failed: %v", err)
	} else {
		var provider novelagent.Provider
		if cfg.NovelAgent.Enabled && strings.EqualFold(cfg.NovelAgent.Provider, "deepseek") && strings.TrimSpace(cfg.DeepSeek.APIKey) != "" {
			provider = novelagent.NewDeepSeekProvider(cfg.DeepSeek, cfg.NovelAgent, nil)
		}
		novelAgentService = novelagent.NewService(novelAgentStore, provider, cfg.NovelAgent.Provider, cfg.NovelAgent)
	}
	var quietHomeService *quiethome.Service
	quietHomeStore, err := quiethome.OpenStore(cfg.Database.Path)
	if err != nil {
		log.Printf("open quiet home database failed: %v", err)
	} else {
		quietHomeService = quiethome.NewService(quietHomeStore, socialStore, realtimeHub)
	}
	giftStore, giftErr := giftledger.OpenStore(cfg.Database.Path)
	if giftErr != nil && cfg.Database.Path != "" {
		log.Printf("open gift ledger: %v", giftErr)
	}
	miniDays, miniDaysErr := minidays.OpenStore(cfg.Database.Path)
	if miniDaysErr != nil && cfg.Database.Path != "" {
		log.Printf("open mini days: %v", miniDaysErr)
	}
	var notebookService *notebook.Service
	notebookStore, notebookErr := notebook.OpenStore(cfg.Database.Path)
	if notebookErr != nil {
		log.Printf("open notebook database: %v", notebookErr)
	} else {
		notebookMediaDir := filepath.Join(filepath.Dir(cfg.Database.Path), "notebook-media")
		notebookService = notebook.NewService(notebookStore, notebookMediaDir, notebook.MaxAudioBytes)
	}
	memeStore, memeErr := meme.OpenStore(cfg.Database.Path)
	var memeService *meme.Service
	if memeErr != nil {
		log.Printf("open meme database: %v", memeErr)
	} else {
		memeService = meme.NewService(memeStore, cfg.Meme.MediaDir)
	}
	api := &Server{
		giftLedger:                giftStore,
		miniDays:                  miniDays,
		memeService:               memeService,
		memeMediaRateLimiter:      NewRateLimiter(time.Minute, 360),
		accessStore:               accessStore,
		authService:               authService,
		blogService:               blogService,
		borrowLedgerStore:         borrowLedgerStore,
		cfg:                       cfg,
		coolingStore:              coolingStore,
		cookingGuideService:       cookingGuideService,
		dailyLuckSignService:      dailyLuckSignService,
		feedbackService:           feedbackService,
		foodRecommendationService: foodRecommendationService,
		goOutChecklistService:     goOutChecklistService,
		focusStore:                focusStore,
		homeConsumablesStore:      homeConsumablesStore,
		homeRecommendationService: homeRecommendationService,
		homeManualStore:           homeManualStore,
		rateLimiter:               NewRateLimiter(cfg.Security.RateLimitWindow, cfg.Security.RateLimitMax),
		authRateLimiter:           NewRateLimiter(authRateLimitWindow(cfg), authRateLimitMax(cfg)),
		scoreCreateRateLimiter:    NewRateLimiter(scoreCreateRateLimitWindow(cfg), scoreCreateRateLimitMax(cfg)),
		realtimeHub:               realtimeHub,
		lotteryService:            lottery.NewService(cfg.Lottery),
		lotteryDrawService:        lottery.NewDrawService(lottery.DrawServiceConfig{}),
		lotteryLabService:         lotterylab.NewService(lotterylab.Config{}),
		leftoverManagerStore:      leftoverManagerStore,
		marketRadarService:        marketradar.NewService(marketradar.Config(cfg.MarketRadar)),
		membershipService:         membershipService,
		diaryService:              diaryService,
		notebookService:           notebookService,
		daysLeftStore:             daysLeftStore,
		procrastinatorStore:       procrastinatorStore,
		dnfActivityService:        dnfActivitySvc,
		momentsService:            momentsService,
		newsService:               newsService,
		parkingLocationStore:      parkingLocationStore,
		partyMemoryCardStore:      partyMemoryCardStore,
		plantIDService:            plantIDService,
		priceRadarService:         priceRadarService,
		quietHomeService:          quietHomeService,
		readingService:            readingService,
		readingImporter:           readingImporter,
		recommendationService:     recommendationService,
		resourceSearchService:     resourcesearch.NewService(cfg.ResourceSearch, resourceSearchStore),
		scoreService:              scoreService,
		socialStore:               socialStore,
		sizeLibraryStore:          sizeLibraryStore,
		shoppingRouteStore:        shoppingRouteStore,
		shoppingRouteProvider:     shoppingRouteProvider,
		stockAlertService:         stockAlertService,
		timeCapsuleStore:          timeCapsuleStore,
		translationService:        translationService,
		ttsService:                ttsService,
		novelAgentService:         novelAgentService,
		novelAgentStore:           novelAgentStore,
		whoDoesItStore:            whoDoesItStore,
		whereIsItStore:            whereIsItStore,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", api.handleHealthz)
	mux.HandleFunc("GET /api/v1/system/ping", api.handlePing)
	mux.HandleFunc("GET /api/v1/holiday-calendar", api.withAPIPipeline(handleHolidayCalendar))
	mux.HandleFunc("GET /api/v1/features", api.withOptionalAuth(api.withAPIPipeline(api.handleVisibleFeatures)))
	registerMiniAdminRoutes(mux, api)
	registerAtelier(mux, api)
	mux.HandleFunc("GET /api/v1/membership/features", api.withAuth(api.withAPIPipeline(api.handleMembershipFeatureMatrix)))
	mux.HandleFunc("GET /api/v1/membership/payment", api.withAuth(api.withAPIPipeline(api.handleMembershipPaymentInfo)))
	mux.HandleFunc("GET /api/v1/admin/membership/settings", api.withAuth(api.withAdmin(api.withAPIPipeline(api.handleAdminMembershipSettings))))
	mux.HandleFunc("POST /api/v1/admin/membership/payment/qr", api.withAuth(api.withAdmin(api.withPaymentQRUploadPipeline(api.handleAdminUploadPaymentQR))))
	mux.HandleFunc("DELETE /api/v1/admin/membership/payment/qr", api.withAuth(api.withAdmin(api.withAPIPipeline(api.handleAdminRemovePaymentQR))))
	mux.HandleFunc("PUT /api/v1/admin/membership/payment/note", api.withAuth(api.withAdmin(api.withAPIPipeline(api.handleAdminUpdatePaymentNote))))
	mux.HandleFunc("GET /payment-qr/", api.handleServePaymentQR)
	mux.HandleFunc("GET /api/v1/admin/features", api.withAuth(api.withAdmin(api.withAPIPipeline(api.handleAdminFeatures))))
	mux.HandleFunc("PUT /api/v1/admin/features/{featureID}/roles", api.withAuth(api.withAdmin(api.withAPIPipeline(api.handleUpdateFeatureRoles))))
	mux.HandleFunc("PUT /api/v1/admin/features/{featureID}/grants", api.withAuth(api.withAdmin(api.withAPIPipeline(api.handleUpdateFeatureGrant))))
	mux.HandleFunc("GET /api/v1/admin/users", api.withAuth(api.withAdmin(api.withAPIPipeline(api.handleAdminUsers))))
	mux.HandleFunc("GET /api/v1/admin/users/{userID}", api.withAuth(api.withAdmin(api.withAPIPipeline(api.handleAdminUser))))
	mux.HandleFunc("PATCH /api/v1/admin/users/{userID}/role", api.withAuth(api.withAdmin(api.withAPIPipeline(api.handleUpdateAdminUserRole))))
	mux.HandleFunc("GET /api/v1/admin/users/{userID}/role-changes", api.withAuth(api.withAdmin(api.withAPIPipeline(api.handleAdminUserRoleChanges))))
	registerImageCompressionRoutes(mux, api)
	registerLotteryRoutes(mux, api)
	registerLotteryLabRoutes(mux, api)
	registerMarketRadarRoutes(mux, api)
	registerStockAlertRoutes(mux, api)
	registerDnfActivityRoutes(mux, api)
	registerNewsRoutes(mux, api)
	registerResourceSearchRoutes(mux, api)
	registerReadingRoutes(mux, api)
	registerAdminReadingRoutes(mux, api)
	registerFeedbackRoutes(mux, api)
	registerFocusRoutes(mux, api)
	registerRecommendationRoutes(mux, api)
	registerFoodRecommendationRoutes(mux, api)
	registerCookingGuideRoutes(mux, api)
	registerDailyLuckSignRoutes(mux, api)
	registerGoOutChecklistRoutes(mux, api)
	registerLeftoverManagerRoutes(mux, api)
	registerDiaryRoutes(mux, api)
	registerNotebookRoutes(mux, api)
	registerGiftLedgerRoutes(mux, api)
	registerMiniDaysRoutes(mux, api)
	registerCoolingRoutes(mux, api)
	registerHomeConsumablesRoutes(mux, api)
	registerDaysLeftRoutes(mux, api)
	registerWhoDoesItRoutes(mux, api)
	registerWhereIsItRoutes(mux, api)
	registerProcrastinatorRoutes(mux, api)
	registerTimeCapsuleRoutes(mux, api)
	registerSizeLibraryRoutes(mux, api)
	registerShoppingRouteRoutes(mux, api)
	registerPartyMemoryCardRoutes(mux, api)
	registerHomeManualRoutes(mux, api)
	registerBorrowLedgerRoutes(mux, api)
	registerParkingLocationRoutes(mux, api)
	registerQuietHomeRoutes(mux, api)
	registerBlogRoutes(mux, api)
	registerHomeRecommendationRoutes(mux, api)
	registerMemeRoutes(mux, api)
	registerMediaLibrary(mux, api)
	registerPlantIDRoutes(mux, api)
	registerPriceRadarRoutes(mux, api)
	registerNovelAgentRoutes(mux, api)
	mux.HandleFunc("POST /api/v1/auth/register", api.withAuthPipeline(api.handleRegister))
	mux.HandleFunc("POST /api/v1/auth/wechat/login", api.withAuthPipeline(api.handleWeChatLogin))
	mux.HandleFunc("POST /api/v1/users/me/wechat", api.withAuth(api.withRateLimitedAPIPipeline("wechat-bind", api.handleBindWeChat)))
	mux.HandleFunc("POST /api/v1/auth/login", api.withAuthPipeline(api.handleLogin))
	mux.HandleFunc("POST /api/v1/auth/password-recovery/question", api.withAuthPipeline(api.handleRecoveryQuestion))
	mux.HandleFunc("POST /api/v1/auth/password-recovery/verify", api.withAuthPipeline(api.handleRecoveryAnswer))
	mux.HandleFunc("POST /api/v1/auth/password-recovery/reset", api.withAuthPipeline(api.handleRecoveryReset))
	mux.HandleFunc("GET /api/v1/auth/me", api.withAuth(api.handleMe))
	mux.HandleFunc("PATCH /api/v1/users/me", api.withAuth(api.withAPIPipeline(api.handleUpdateProfile)))
	mux.HandleFunc("PATCH /api/v1/users/me/password", api.withAuth(api.withAPIPipeline(api.handleChangePassword)))
	mux.HandleFunc("POST /api/v1/users/me/avatar", api.withAuth(api.withAvatarPipeline(api.handleUploadAvatar)))
	mux.HandleFunc("GET /api/v1/users/search", api.withAuth(api.withAPIPipeline(api.handleSearchUsers)))
	mux.HandleFunc("POST /api/v1/friend-requests", api.withAuth(api.withRateLimitedAPIPipeline("friend-request", api.handleCreateFriendRequest)))
	mux.HandleFunc("GET /api/v1/friend-requests", api.withAuth(api.withAPIPipeline(api.handleListFriendRequests)))
	mux.HandleFunc("POST /api/v1/friend-requests/{requestID}/accept", api.withAuth(api.withAPIPipeline(api.handleAcceptFriendRequest)))
	mux.HandleFunc("POST /api/v1/friend-requests/{requestID}/reject", api.withAuth(api.withAPIPipeline(api.handleRejectFriendRequest)))
	mux.HandleFunc("GET /api/v1/friends", api.withAuth(api.withAPIPipeline(api.handleListFriends)))
	mux.HandleFunc("GET /api/v1/conversations", api.withAuth(api.withAPIPipeline(api.handleListConversations)))
	mux.HandleFunc("GET /api/v1/conversations/{conversationID}/messages", api.withAuth(api.withAPIPipeline(api.handleListMessages)))
	mux.HandleFunc("POST /api/v1/conversations/{conversationID}/messages", api.withAuth(api.withAPIPipeline(api.handleCreateMessage)))
	mux.HandleFunc("POST /api/v1/conversations/{conversationID}/read", api.withAuth(api.withAPIPipeline(api.handleMarkConversationRead)))
	mux.HandleFunc("POST /api/v1/realtime/ticket", api.withAuth(api.withAPIPipeline(api.handleCreateRealtimeTicket)))
	mux.HandleFunc("GET /api/v1/realtime/ws", api.handleRealtime)
	registerMomentsRoutes(mux, api)
	registerScoreRoutes(mux, api)
	street := newStreetHub()
	mux.HandleFunc("GET /api/v1/miniprogram/hotstreet/ws", api.withRateLimitedAPIPipeline("hotstreet-ws", api.withOptionalAuth(api.streetSocket(street))))
	zombieRooms := newZombieHub()
	api.zombieRooms = zombieRooms
	zombieRooms.voices = &api.battleVoice
	mux.HandleFunc("GET /api/v1/miniprogram/zombie/ws", api.withRateLimitedAPIPipeline("zombie-ws", api.withOptionalAuth(api.zombieSocket(zombieRooms))))
	mux.HandleFunc("POST /api/v1/game-matches", api.withAuth(api.withRateLimitedAPIPipeline("game-match", api.handleCreateGameMatch)))
	mux.HandleFunc("GET /api/v1/game-matches", api.withAuth(api.withAPIPipeline(api.handleListGameMatches)))
	mux.HandleFunc("GET /api/v1/game-matches/{matchID}", api.withAuth(api.withAPIPipeline(api.handleGetGameMatch)))
	mux.HandleFunc("POST /api/v1/game-matches/{matchID}/accept", api.withAuth(api.withAPIPipeline(api.handleAcceptGameMatch)))
	mux.HandleFunc("POST /api/v1/game-matches/{matchID}/decline", api.withAuth(api.withAPIPipeline(api.handleDeclineGameMatch)))
	mux.HandleFunc("POST /api/v1/game-matches/{matchID}/moves", api.withAuth(api.withRateLimitedAPIPipeline("game-move", api.handleCreateGameMove)))
	mux.HandleFunc("POST /api/v1/game-matches/{matchID}/resign", api.withAuth(api.withAPIPipeline(api.handleResignGameMatch)))
	mux.HandleFunc("POST /api/v1/game-scores", api.withAuth(api.withRateLimitedAPIPipeline("game-score", api.handleCreateGameScore)))
	mux.HandleFunc("GET /api/v1/game-leaderboards/{gameID}", api.withAuth(api.withAPIPipeline(api.handleGetGameLeaderboard)))
	mux.HandleFunc("POST /api/v1/translation/translate", api.withTextPipeline(api.handleTranslate))
	mux.HandleFunc("POST /api/translate", api.withTextPipeline(api.handleTranslate))
	mux.HandleFunc("POST /api/v1/tts/synthesize", api.withTTSPipeline(api.handleSynthesize))
	mux.HandleFunc("POST /api/synthesize", api.withTTSPipeline(api.handleSynthesize))
	mux.HandleFunc("GET /voice/", api.handleServeAudio)
	mux.HandleFunc("GET /avatars/", api.handleServeAvatar)
	mux.HandleFunc("GET /moment-media/", api.handleServeMomentMedia)
	mux.HandleFunc("GET /blog-media/", api.handleServeBlogMedia)

	handler := api.withGlobalMiddleware(mux)

	monitorContext, monitorCancel := context.WithCancel(context.Background())
	go api.monitorZombie(monitorContext, zombieRooms)
	go api.monitorStreet(monitorContext, street)
	if scoreService != nil {
		go api.monitorHoldem(monitorContext)
		go func() {
			ticker := time.NewTicker(5 * time.Second)
			defer ticker.Stop()
			for {
				if err := scoreService.CloseIdleRooms(monitorContext); err != nil && monitorContext.Err() == nil {
					log.Printf("close idle rooms: %v", err)
				}
				select {
				case <-monitorContext.Done():
					return
				case <-ticker.C:
				}
			}
		}()
	}
	api.memeContext = monitorContext
	var memeDone chan struct{}
	if memeService != nil && cfg.Meme.WorkerEnabled {
		memeDone = make(chan struct{})
		go func() { defer close(memeDone); memeService.Run(monitorContext) }()
	}
	if quietHomeService != nil {
		go quietHomeService.Run(monitorContext, 30*time.Second)
	}
	if stockAlertService != nil {
		go stockAlertService.Run(monitorContext)
	}
	if dnfActivitySvc != nil {
		go dnfActivitySvc.Run(monitorContext)
	}
	if timeCapsuleStore != nil {
		go timeCapsuleStore.OpenDueLoop(monitorContext, time.Minute)
	}
	if coolingStore != nil {
		go coolingStore.Run(monitorContext)
	}
	server := &http.Server{
		Addr:         fmt.Sprintf("%s:%d", cfg.Server.Host, cfg.Server.Port),
		Handler:      handler,
		ReadTimeout:  cfg.Server.ReadTimeout,
		WriteTimeout: cfg.Server.WriteTimeout,
	}
	if giftStore != nil {
		server.RegisterOnShutdown(func() { _ = giftStore.Close() })
	}
	if miniDays != nil {
		done := make(chan struct{})
		go func() {
			defer close(done)
			// Gate scheduled reminders using the destination of the WeChat subscription.
			env := strings.ToLower(strings.TrimSpace(cfg.WeChatMiniProgram.EnvVersion))
			miniDays.Run(miniadmin.WithFeatureVersion(monitorContext, env), api.allowDaysLeftReminder, api.sendDaysLeftNotice)
		}()
		server.RegisterOnShutdown(func() {
			monitorCancel()
			<-done
			_ = miniDays.Close()
		})
	}
	if notebookService != nil {
		server.RegisterOnShutdown(func() {
			_ = notebookService.Store().Close()
		})
	}
	if memeStore != nil {
		server.RegisterOnShutdown(func() {
			monitorCancel()
			if memeDone != nil {
				<-memeDone
			}
			_ = memeStore.Close()
		})
	}
	if whereIsItStore != nil {
		server.RegisterOnShutdown(func() {
			_ = whereIsItStore.Close()
		})
	}
	if daysLeftStore != nil {
		server.RegisterOnShutdown(func() {
			_ = daysLeftStore.Close()
		})
	}
	if homeConsumablesStore != nil {
		server.RegisterOnShutdown(func() {
			_ = homeConsumablesStore.Close()
		})
	}
	if coolingStore != nil {
		server.RegisterOnShutdown(func() {
			_ = coolingStore.Close()
		})
	}
	if goOutChecklistStore != nil {
		server.RegisterOnShutdown(func() {
			_ = goOutChecklistStore.Close()
		})
	}
	if whoDoesItStore != nil {
		server.RegisterOnShutdown(func() {
			_ = whoDoesItStore.Close()
		})
	}
	if procrastinatorStore != nil {
		server.RegisterOnShutdown(func() {
			_ = procrastinatorStore.Close()
		})
	}
	if timeCapsuleStore != nil {
		server.RegisterOnShutdown(func() {
			_ = timeCapsuleStore.Close()
		})
	}
	if sizeLibraryStore != nil {
		server.RegisterOnShutdown(func() {
			_ = sizeLibraryStore.Close()
		})
	}
	if leftoverManagerStore != nil {
		server.RegisterOnShutdown(func() {
			_ = leftoverManagerStore.Close()
		})
	}
	if shoppingRouteStore != nil {
		server.RegisterOnShutdown(func() {
			_ = shoppingRouteStore.Close()
		})
	}
	if partyMemoryCardStore != nil {
		server.RegisterOnShutdown(func() {
			_ = partyMemoryCardStore.Close()
		})
	}
	if homeManualStore != nil {
		server.RegisterOnShutdown(func() {
			_ = homeManualStore.Close()
		})
	}
	if parkingLocationStore != nil {
		server.RegisterOnShutdown(func() {
			_ = parkingLocationStore.Close()
		})
	}
	if borrowLedgerStore != nil {
		server.RegisterOnShutdown(func() {
			_ = borrowLedgerStore.Close()
		})
	}
	if quietHomeStore != nil {
		server.RegisterOnShutdown(func() {
			_ = quietHomeStore.Close()
		})
	}
	if plantIDStore != nil {
		server.RegisterOnShutdown(func() {
			_ = plantIDStore.Close()
		})
	}
	if stockAlertStore != nil {
		server.RegisterOnShutdown(func() {
			_ = stockAlertStore.Close()
		})
	}
	if dnfActivityStore != nil {
		server.RegisterOnShutdown(func() {
			_ = dnfActivityStore.Close()
		})
	}
	if priceRadarStore != nil {
		server.RegisterOnShutdown(func() {
			_ = priceRadarStore.Close()
		})
	}
	if dailyLuckSignStore != nil {
		server.RegisterOnShutdown(func() {
			_ = dailyLuckSignStore.Close()
		})
	}
	if goOutChecklistStore != nil {
		server.RegisterOnShutdown(func() {
			_ = goOutChecklistStore.Close()
		})
	}
	if novelAgentStore != nil {
		server.RegisterOnShutdown(func() {
			_ = novelAgentStore.Close()
		})
	}
	server.RegisterOnShutdown(monitorCancel)
	server.RegisterOnShutdown(api.featureEvents.shutdown)
	return server
}

func (s *Server) withAPIPipeline(next http.HandlerFunc) http.HandlerFunc {
	return s.withJSONPipeline("", next)
}

func (s *Server) withAuthPipeline(next http.HandlerFunc) http.HandlerFunc {
	return s.withJSONPipelineAndLimiter("auth", s.authLimiter(), next)
}

func (s *Server) withRateLimitedAPIPipeline(scope string, next http.HandlerFunc) http.HandlerFunc {
	return s.withJSONPipeline(scope, next)
}

func (s *Server) withScoreCreateRateLimitedPipeline(next http.HandlerFunc) http.HandlerFunc {
	return s.withJSONPipelineAndLimiter("score-create", s.scoreCreateLimiter(), next)
}

func (s *Server) withJSONPipeline(scope string, next http.HandlerFunc) http.HandlerFunc {
	return s.withJSONPipelineAndLimiter(scope, s.rateLimiter, next)
}

func (s *Server) withJSONPipelineAndLimiter(scope string, limiter *RateLimiter, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.allowOrigin(r) {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "origin_not_allowed"})
			return
		}

		if scope != "" && !s.allowRateLimitedRequestWithLimiter(w, r, limiter, scope) {
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, s.cfg.Security.MaxRequestBodyBytes)
		next.ServeHTTP(w, r)
	}
}

func (s *Server) withAvatarPipeline(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.allowOrigin(r) {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "origin_not_allowed"})
			return
		}

		if !s.allowRateLimitedRequest(w, r, "avatar") {
			return
		}

		next.ServeHTTP(w, r)
	}
}

func (s *Server) withReadingUploadPipeline(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.allowOrigin(r) {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "origin_not_allowed"})
			return
		}
		if !s.allowRateLimitedRequest(w, r, "reading-upload") {
			return
		}
		limit := s.cfg.Storage.MaxReadingUploadBytes
		if limit <= 0 {
			limit = 50 << 20
		}
		r.Body = http.MaxBytesReader(w, r.Body, limit+(1<<20))
		next.ServeHTTP(w, r)
	}
}

func (s *Server) withTextPipeline(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.allowOrigin(r) {
			writeJSON(w, http.StatusForbidden, map[string]any{
				"error": "origin_not_allowed",
			})
			return
		}

		if !s.allowRateLimitedRequest(w, r, "text") {
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, s.cfg.Security.MaxRequestBodyBytes)
		next.ServeHTTP(w, r)
	}
}

func (s *Server) withGlobalMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if recovered := recover(); recovered != nil {
				log.Printf("panic recovered: %v", recovered)
				writeJSON(w, http.StatusInternalServerError, map[string]any{
					"error": "internal_server_error",
				})
			}
		}()

		s.applyCORS(w, r)
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		// The runtime only selects an entry configuration. It never supplies
		// an identity, a role, or the target of a management operation.
		if env := r.Header.Get("X-Mini-Env-Version"); env != "" && !isMiniAdminRequest(r) {
			r = r.WithContext(miniadmin.WithFeatureVersion(r.Context(), env))
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) withTTSPipeline(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.allowOrigin(r) {
			writeJSON(w, http.StatusForbidden, map[string]any{
				"error": "origin_not_allowed",
			})
			return
		}

		if !s.allowRateLimitedRequest(w, r, "tts") {
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, s.cfg.Security.MaxRequestBodyBytes)
		next.ServeHTTP(w, r)
	}
}

func (s *Server) handleHealthz(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":     true,
		"status": "healthy",
	})
}

func (s *Server) handlePing(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"message": "pong",
	})
}

func (s *Server) handleTranslate(w http.ResponseWriter, r *http.Request) {
	if s.translationService == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"error":  "translation_not_configured",
			"detail": "DEEPSEEK_API_KEY is not configured on the backend",
		})
		return
	}

	var request translation.TranslateRequest
	if err := decodeJSONBody(r, &request); err != nil {
		statusCode := http.StatusBadRequest
		if errors.Is(err, ErrRequestTooLarge) {
			statusCode = http.StatusRequestEntityTooLarge
		}
		writeJSON(w, statusCode, map[string]any{
			"error":  "invalid_request_body",
			"detail": err.Error(),
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), s.cfg.DeepSeek.RequestTimeout)
	defer cancel()

	result, err := s.translationService.Translate(ctx, request)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error":  "translate_failed",
			"detail": err.Error(),
		})
		return
	}

	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleSynthesize(w http.ResponseWriter, r *http.Request) {
	if s.ttsService == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"error":  "tts_not_configured",
			"detail": "VOLC_APP_ID or VOLC_ACCESS_TOKEN is not configured on the backend",
		})
		return
	}

	var request tts.SynthesizeRequest

	if err := decodeJSONBody(r, &request); err != nil {
		statusCode := http.StatusBadRequest
		if errors.Is(err, ErrRequestTooLarge) {
			statusCode = http.StatusRequestEntityTooLarge
		}
		writeJSON(w, statusCode, map[string]any{
			"error":  "invalid_request_body",
			"detail": err.Error(),
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), s.cfg.TTS.RequestTimeout)
	defer cancel()

	result, err := s.ttsService.Synthesize(ctx, request)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error":  "synthesize_failed",
			"detail": err.Error(),
		})
		return
	}

	audioURL := result.RelativeAudioURL
	if baseURL := strings.TrimSpace(s.cfg.Server.PublicBaseURL); baseURL != "" {
		audioURL = strings.TrimRight(baseURL, "/") + result.RelativeAudioURL
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"audioUrl":   audioURL,
		"fileName":   result.FileName,
		"filePath":   result.FilePath,
		"resourceId": result.ResourceID,
		"success":    true,
	})
}

func (s *Server) handleServeAudio(w http.ResponseWriter, r *http.Request) {
	fileName := filepath.Base(strings.TrimPrefix(r.URL.Path, "/voice/"))
	if fileName == "." || fileName == "" {
		writeJSON(w, http.StatusNotFound, map[string]any{
			"error": "file_not_found",
		})
		return
	}

	filePath := filepath.Join(s.cfg.Storage.AudioDir, fileName)
	file, err := os.Open(filePath)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]any{
			"error":  "file_not_found",
			"detail": err.Error(),
		})
		return
	}
	defer file.Close()

	info, err := file.Stat()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{
			"error":  "read_file_failed",
			"detail": err.Error(),
		})
		return
	}

	http.ServeContent(w, r, info.Name(), info.ModTime(), file)
}

func (s *Server) applyCORS(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")

	if len(s.cfg.Server.AllowedOrigins) == 0 {
		w.Header().Set("Access-Control-Allow-Origin", "*")
	} else if origin != "" && s.originAllowed(origin) {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
	}

	w.Header().Set("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Mini-Env-Version,X-Diary-Unlock-Token,X-Home-Manual-Unlock-Token,X-Notebook-Unlock-Token")
	w.Header().Set("Access-Control-Expose-Headers", "Content-Disposition,Content-Length,Retry-After,X-Original-Size,X-Compressed-Size,X-Compression-Ratio")
}

func (s *Server) allowOrigin(r *http.Request) bool {
	if len(s.cfg.Server.AllowedOrigins) == 0 {
		return true
	}

	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin == "" {
		return true
	}

	return s.originAllowed(origin)
}

func (s *Server) originAllowed(origin string) bool {
	for _, allowed := range s.cfg.Server.AllowedOrigins {
		if origin == allowed {
			return true
		}
	}

	return false
}

var ErrRequestTooLarge = errors.New("request body too large")

func decodeJSONBody(r *http.Request, target any) error {
	defer r.Body.Close()

	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		if strings.Contains(err.Error(), "http: request body too large") {
			return ErrRequestTooLarge
		}
		return err
	}

	if err := decoder.Decode(&struct{}{}); err != nil && !errors.Is(err, io.EOF) {
		return fmt.Errorf("request body must contain a single JSON object")
	}

	return nil
}

func writeJSON(w http.ResponseWriter, statusCode int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(statusCode)
	_ = json.NewEncoder(w).Encode(payload)
}
