import StatsCard, { type TStatsCard } from"./StatsCard";


type TStatsCards = {
 card1: TStatsCard;
 card2: TStatsCard;
 card3: TStatsCard;
 card4?: TStatsCard;
}

const StatsCards = ({ card1, card2, card3, card4 }: TStatsCards) => {
 const cards = card4 ? [card1, card2, card3, card4] : [card1, card2, card3];
 return (
 <div className={`grid gap-4 md:grid-cols-2 [&>.stats-card]:w-full ${card4 ? 'xl:grid-cols-4' : 'lg:grid-cols-3'}`}>
 {cards.map(card => <StatsCard key={card.text} {...card} />)}
 </div>
 );
};

export default StatsCards;
