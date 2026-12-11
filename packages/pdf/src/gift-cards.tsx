import {
  Document,
  Page,
  renderToBuffer,
  StyleSheet,
  Text,
  View,
} from "@react-pdf/renderer";

import { DISPLAY, documentDate, INK, LINE, MUTED, SANS } from "./product-pdf";

/**
 * Gift a Smile Cards for one Neighbourhood: six to an A4 sheet, in the
 * order given (the handover list's), each with a cut line around it. A Card
 * carries the child's first name, the final words and the sign-off, and
 * nothing else about the child or the donor.
 */

export interface GiftCardsProps {
  cards: { firstName: string; signOff: string; text: string }[];
  /** The day the Cards are for; fixes the document dates. */
  day: string;
  neighbourhood: string;
  title: string;
}

const PER_PAGE = 6;

const styles = StyleSheet.create({
  card: {
    borderColor: LINE,
    borderStyle: "dashed",
    borderWidth: 1,
    height: "33.33%",
    justifyContent: "space-between",
    padding: 22,
    width: "50%",
  },
  from: { color: MUTED, fontFamily: SANS, fontSize: 9 },
  name: { color: INK, fontFamily: DISPLAY, fontSize: 20, fontWeight: 600 },
  page: { flexDirection: "row", flexWrap: "wrap", padding: 18 },
  signOff: { color: INK, fontFamily: SANS, fontSize: 12, fontWeight: 600 },
  text: {
    color: INK,
    fontFamily: SANS,
    fontSize: 11.5,
    lineHeight: 1.45,
    marginTop: 10,
  },
  to: { color: MUTED, fontFamily: SANS, fontSize: 9 },
});

function GiftCards(props: GiftCardsProps) {
  const pages: GiftCardsProps["cards"][] = [];
  for (let start = 0; start < props.cards.length; start += PER_PAGE) {
    pages.push(props.cards.slice(start, start + PER_PAGE));
  }
  return (
    <Document
      author="Proud Indian"
      creationDate={documentDate(props.day)}
      creator="Proud Indian"
      modificationDate={documentDate(props.day)}
      producer="Proud Indian"
      subject="Gift a Smile Cards"
      title={`${props.title}: Cards for ${props.neighbourhood}`}
    >
      {pages.map((cards, page) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: pages never reorder
        <Page key={page} size="A4" style={styles.page}>
          {cards.map((card, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two children can share a first name
            <View key={index} style={styles.card} wrap={false}>
              <View>
                <Text style={styles.to}>For</Text>
                <Text style={styles.name}>{card.firstName}</Text>
                <Text style={styles.text}>{card.text}</Text>
              </View>
              <View>
                <Text style={styles.from}>From</Text>
                <Text style={styles.signOff}>{card.signOff}</Text>
              </View>
            </View>
          ))}
        </Page>
      ))}
    </Document>
  );
}

export function generateGiftCardsPdf(props: GiftCardsProps): Promise<Buffer> {
  return renderToBuffer(<GiftCards {...props} />);
}
